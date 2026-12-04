import { DatabaseSync } from "node:sqlite"
import { Hono } from "hono"
import { describe, expect, it } from "vitest"
import { statsRoutes } from "./stats"

/**
 * /api/stats/unpriced 的行为测试。
 *
 * 重点守两条：
 * 1. 只列 cost_cents 为 null 的行，有价格的不能混进来
 * 2. 时间范围过滤要生效
 */

function memDb() {
  const db = new DatabaseSync(":memory:")
  db.exec(`CREATE TABLE requests (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    dedupe_key TEXT NOT NULL,
    session_id TEXT,
    seq INTEGER,
    ts INTEGER NOT NULL,
    day TEXT NOT NULL,
    provider TEXT,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read INTEGER NOT NULL DEFAULT 0,
    cache_write INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    project_path TEXT,
    ts_source TEXT,
    ingested_at INTEGER NOT NULL,
    cost_cents INTEGER,
    cost_source TEXT,
    price_version TEXT,
    cost_flags TEXT
  )`)
  return db
}

type Row = {
  day: string
  model: string
  provider: string | null
  cost: number | null
  input?: number
  output?: number
}

function insert(db: DatabaseSync, rows: Row[]) {
  const stmt = db.prepare(
    `INSERT INTO requests
     (source, dedupe_key, ts, day, provider, model,
      input_tokens, output_tokens, cache_read, cache_write, total_tokens,
      ingested_at, cost_cents, cost_source)
     VALUES ('dsh', ?, 0, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)`
  )
  rows.forEach((r, i) => {
    stmt.run(
      "k" + i,
      r.day,
      r.provider,
      r.model,
      r.input ?? 100,
      r.output ?? 50,
      r.cost,
      r.cost === null ? "none" : "exact"
    )
  })
}

function call(db: DatabaseSync, query: string) {
  const app = new Hono()
  app.route("/api/stats", statsRoutes(db))
  return app.request("/api/stats/unpriced?" + query)
}

describe("GET /api/stats/unpriced", () => {
  it("只返回未定价的模型，有价格的排除", async () => {
    const db = memDb()
    insert(db, [
      { day: "2026-12-01", model: "priced-a", provider: "gw", cost: 100 },
      { day: "2026-12-01", model: "unpriced-a", provider: "gw", cost: null },
      { day: "2026-12-01", model: "unpriced-a", provider: "gw", cost: null },
    ])

    const res = await call(db, "from=2026-12-01&to=2026-12-01")
    const json = (await res.json()) as any

    expect(res.status).toBe(200)
    expect(json.rows).toHaveLength(1)
    expect(json.rows[0].model).toBe("unpriced-a")
    expect(json.rows[0].requests).toBe(2)
  })

  it("按请求数降序", async () => {
    const db = memDb()
    insert(db, [
      { day: "2026-12-01", model: "few", provider: "gw", cost: null },
      { day: "2026-12-01", model: "many", provider: "gw", cost: null },
      { day: "2026-12-01", model: "many", provider: "gw", cost: null },
      { day: "2026-12-01", model: "many", provider: "gw", cost: null },
    ])

    const json = (await (await call(db, "from=2026-12-01&to=2026-12-01")).json()) as any
    expect(json.rows.map((r: any) => r.model)).toEqual(["many", "few"])
  })

  it("同一模型多个 provider 时合并到一行，provider 用逗号连起来", async () => {
    const db = memDb()
    insert(db, [
      { day: "2026-12-01", model: "shared", provider: "gw-a", cost: null },
      { day: "2026-12-01", model: "shared", provider: "gw-b", cost: null },
    ])

    const json = (await (await call(db, "from=2026-12-01&to=2026-12-01")).json()) as any
    expect(json.rows).toHaveLength(1)
    expect(json.rows[0].providers.split(",").sort()).toEqual(["gw-a", "gw-b"])
  })

  it("时间范围过滤生效", async () => {
    const db = memDb()
    insert(db, [
      { day: "2026-11-01", model: "old", provider: "gw", cost: null },
      { day: "2026-12-01", model: "new", provider: "gw", cost: null },
    ])

    const json = (await (await call(db, "from=2026-12-01&to=2026-12-01")).json()) as any
    expect(json.rows.map((r: any) => r.model)).toEqual(["new"])
  })

  it("全都有价格时返回空清单，total.models 为 0", async () => {
    const db = memDb()
    insert(db, [{ day: "2026-12-01", model: "priced", provider: "gw", cost: 10 }])

    const json = (await (await call(db, "from=2026-12-01&to=2026-12-01")).json()) as any
    expect(json.rows).toEqual([])
    expect(json.totals.models).toBe(0)
    expect(json.totals.requests).toBe(0)
  })

  it("token 合计正确", async () => {
    const db = memDb()
    insert(db, [
      { day: "2026-12-01", model: "u", provider: "gw", cost: null, input: 100, output: 20 },
      { day: "2026-12-01", model: "u", provider: "gw", cost: null, input: 200, output: 30 },
    ])

    const json = (await (await call(db, "from=2026-12-01&to=2026-12-01")).json()) as any
    expect(json.totals.tokens).toBe(350)
  })

  it("非法日期返回 400", async () => {
    const db = memDb()
    const res = await call(db, "from=bad&to=x")
    expect(res.status).toBe(400)
  })
})
