import { DatabaseSync } from "node:sqlite"
import { Hono } from "hono"
import { describe, expect, it } from "vitest"
import { statsRoutes } from "./stats"

/**
 * 筛选必须由 SQL 完成，这样 totals 和 groups 小计才会跟着变。
 * 这组测试守的就是「表里少了行、汇总还是全量」这个错位。
 */

function memDb() {
  const db = new DatabaseSync(":memory:")
  db.exec(`CREATE TABLE requests (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    dedupe_key TEXT NOT NULL,
    ts INTEGER NOT NULL,
    day TEXT NOT NULL,
    provider TEXT,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read INTEGER NOT NULL DEFAULT 0,
    cache_write INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    cost_cents INTEGER,
    cost_source TEXT,
    price_version TEXT,
    cost_flags TEXT
  )`)
  return db
}

type Seed = { day: string; model: string; provider: string; cost: number; n?: number }

function seed(db: DatabaseSync, rows: Seed[]) {
  const ins = db.prepare(
    `INSERT INTO requests (source, dedupe_key, ts, day, provider, model, input_tokens, output_tokens, total_tokens, cost_cents, cost_source)
     VALUES ('dsh', ?, 0, ?, ?, ?, 100, 50, 150, ?, 'exact')`
  )
  let i = 0
  for (const r of rows) {
    for (let k = 0; k < (r.n ?? 1); k++) ins.run("k" + i++, r.day, r.provider, r.model, r.cost)
  }
}

function app(db: DatabaseSync) {
  const a = new Hono()
  a.route("/api/stats", statsRoutes(db))
  return a
}

const RANGE = "from=2026-12-01&to=2026-12-01"

describe("by-model 筛选", () => {
  function mk() {
    const d = memDb()
    seed(d, [
      { day: "2026-12-01", model: "m-a", provider: "gw-x", cost: 1000 },
      { day: "2026-12-01", model: "m-b", provider: "gw-y", cost: 500 },
      { day: "2026-12-01", model: "m-c", provider: "gw-x", cost: 200 },
    ])
    return d
  }

  it("不筛选时返回全部", async () => {
    const j = (await (await app(mk()).request("/api/stats/by-model?" + RANGE)).json()) as any
    expect(j.totals.models).toBe(3)
    expect(j.totals.costCents).toBe(1700)
  })

  it("按 model 筛选后合计重算", async () => {
    const j = (await (await app(mk()).request("/api/stats/by-model?" + RANGE + "&model=m-a")).json()) as any
    expect(j.totals.models).toBe(1)
    expect(j.totals.costCents).toBe(1000)
  })

  it("按 provider 模糊筛选后合计重算", async () => {
    const j = (await (await app(mk()).request("/api/stats/by-model?" + RANGE + "&provider=gw-x")).json()) as any
    expect(j.totals.models).toBe(2)
    expect(j.totals.costCents).toBe(1200)
  })

  it("provider 模糊匹配带上同族网关", async () => {
    const d = memDb()
    seed(d, [
      { day: "2026-12-01", model: "m1", provider: "gw", cost: 100 },
      { day: "2026-12-01", model: "m2", provider: "gw-global", cost: 200 },
    ])
    const j = (await (await app(d).request("/api/stats/by-model?" + RANGE + "&provider=gw")).json()) as any
    expect(j.totals.models).toBe(2)
    expect(j.totals.costCents).toBe(300)
  })

  it("providerExact 不带上同族（下钻用）", async () => {
    const d = memDb()
    seed(d, [
      { day: "2026-12-01", model: "m1", provider: "gw", cost: 100 },
      { day: "2026-12-01", model: "m2", provider: "gw-global", cost: 200 },
    ])
    const j = (await (await app(d).request("/api/stats/by-model?" + RANGE + "&providerExact=gw")).json()) as any
    expect(j.totals.models).toBe(1)
    expect(j.totals.costCents).toBe(100)
  })

  it("筛选后分组小计之和等于总计", async () => {
    const j = (await (await app(mk()).request("/api/stats/by-model?" + RANGE + "&provider=gw-x")).json()) as any
    const sum = j.groups.reduce((s: number, g: any) => s + g.costCents, 0)
    expect(sum).toBe(j.totals.costCents)
    expect(sum).toBe(1200)
  })
})

describe("by-provider", () => {
  function mk() {
    const d = memDb()
    seed(d, [
      { day: "2026-12-01", model: "m-a", provider: "gw-x", cost: 1000, n: 2 },
      { day: "2026-12-01", model: "m-b", provider: "gw-x", cost: 500 },
      { day: "2026-12-01", model: "m-c", provider: "gw-y", cost: 200 },
    ])
    return d
  }

  it("按服务商聚合并降序", async () => {
    const j = (await (await app(mk()).request("/api/stats/by-provider?" + RANGE)).json()) as any
    expect(j.totals.providers).toBe(2)
    expect(j.rows[0].provider).toBe("gw-x")
    expect(j.rows[0].cost_cents).toBe(2500)
    expect(j.rows[0].modelCount).toBe(2)
    expect(j.rows[0].requests).toBe(3)
  })

  it("服务商合计等于模型总计", async () => {
    const a = (await (await app(mk()).request("/api/stats/by-provider?" + RANGE)).json()) as any
    const b = (await (await app(mk()).request("/api/stats/by-model?" + RANGE)).json()) as any
    expect(a.totals.costCents).toBe(b.totals.costCents)
  })
})

describe("model-detail 下钻", () => {
  it("按服务商拆开，合计等于该模型总额", async () => {
    const d = memDb()
    seed(d, [
      { day: "2026-12-01", model: "shared", provider: "gw-1", cost: 300 },
      { day: "2026-12-01", model: "shared", provider: "gw-2", cost: 700 },
      { day: "2026-12-01", model: "other", provider: "gw-1", cost: 999 },
    ])
    const j = (await (await app(d).request("/api/stats/model-detail?" + RANGE + "&model=shared")).json()) as any
    expect(j.totals.providers).toBe(2)
    expect(j.totals.costCents).toBe(1000)
    expect(j.rows[0].provider).toBe("gw-2")
  })

  it("缺 model 参数返回 400", async () => {
    const res = await app(memDb()).request("/api/stats/model-detail?" + RANGE)
    expect(res.status).toBe(400)
  })
})
