import { DatabaseSync } from "node:sqlite"
import { describe, expect, it } from "vitest"
import { repriceModel, restoreOfficialPrice } from "./reprice"
import { upsertManualPrice } from "./manual"
import type { ModelPrice, PriceTable } from "./table"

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
  db.exec(`CREATE TABLE manual_prices (
    model TEXT PRIMARY KEY,
    input REAL NOT NULL,
    output REAL NOT NULL,
    cache_read REAL NOT NULL DEFAULT 0,
    cache_write REAL NOT NULL DEFAULT 0,
    note TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`)
  db.exec(`CREATE TABLE price_audit (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    action TEXT NOT NULL,
    model TEXT,
    detail TEXT,
    rows_affected INTEGER NOT NULL DEFAULT 0
  )`)
  return db
}

function price(input: number): ModelPrice {
  return { input, output: input * 2, cacheRead: 0, cacheWrite: 0, hasCacheRead: true, hasCacheWrite: true }
}

function tableOf(models: Record<string, ModelPrice>): PriceTable {
  return {
    models: new Map(Object.entries(models)),
    periodModels: new Map(),
    aliases: new Map(),
    fallback: null,
    currency: "CNY",
    rates: new Map([["CNY", 1]]),
    loadedAt: "",
    source: "test",
    warnings: [],
    version: "v1",
  }
}

function insertRows(db: DatabaseSync, model: string, n: number) {
  const ins = db.prepare(`INSERT INTO requests
    (source, dedupe_key, ts, day, provider, model, input_tokens, output_tokens, cache_read, cache_write, total_tokens)
    VALUES (?,?,0,?,?,?,?,?,?,?,?)`)
  for (let i = 0; i < n; i++) {
    ins.run("dsh", model + "-" + i, "2026-12-01", "gw", model, 1000000, 0, 0, 0, 1000000)
  }
}

describe("repriceModel", () => {
  it("用手工价补算未定价行", () => {
    const db = memDb()
    insertRows(db, "m1", 2)
    upsertManualPrice(db, { model: "m1", input: 5, output: 10, cacheRead: 0, cacheWrite: 0 })

    const res = repriceModel(db, tableOf({}), "m1")
    expect(res.filled).toBe(2)
    expect(res.remaining).toBe(0)

    const rows = db.prepare("SELECT cost_cents, cost_source FROM requests").all() as any[]
    // 1M 输入 token × 5 元/1M = 5 元 = 500 分
    expect(rows[0].cost_cents).toBe(500)
    expect(rows[0].cost_source).toBe("manual")
  })

  it("已经算过的行不动", () => {
    const db = memDb()
    insertRows(db, "m1", 1)
    db.exec("UPDATE requests SET cost_cents = 999, cost_source = 'exact'")

    upsertManualPrice(db, { model: "m1", input: 5, output: 10, cacheRead: 0, cacheWrite: 0 })
    const res = repriceModel(db, tableOf({}), "m1")
    expect(res.filled).toBe(0)

    const row = db.prepare("SELECT cost_cents, cost_source FROM requests").get() as any
    expect(row.cost_cents).toBe(999)
    expect(row.cost_source).toBe("exact")
  })

  it("没有价格时保持 null", () => {
    const db = memDb()
    insertRows(db, "nope", 1)
    const res = repriceModel(db, tableOf({}), "nope")
    expect(res.filled).toBe(0)
    expect(res.remaining).toBe(1)
  })

  it("写一条 reprice 审计", () => {
    const db = memDb()
    insertRows(db, "m1", 1)
    upsertManualPrice(db, { model: "m1", input: 5, output: 10, cacheRead: 0, cacheWrite: 0 })
    repriceModel(db, tableOf({}), "m1")

    const audit = db.prepare("SELECT action, rows_affected FROM price_audit").all() as any[]
    expect(audit.some((a) => a.action === "reprice" && a.rows_affected === 1)).toBe(true)
  })
})

describe("restoreOfficialPrice", () => {
  it("把 manual 行改回官方价", () => {
    const db = memDb()
    insertRows(db, "m1", 2)
    upsertManualPrice(db, { model: "m1", input: 100, output: 200, cacheRead: 0, cacheWrite: 0 })
    // 官方没有这个模型时，手工价才生效
    repriceModel(db, tableOf({}), "m1")

    // 手工价：1M × 100 = 10000 分
    let row = db.prepare("SELECT cost_cents, cost_source FROM requests").get() as any
    expect(row.cost_cents).toBe(10000)
    expect(row.cost_source).toBe("manual")

    const res = restoreOfficialPrice(db, tableOf({ m1: price(1) }), "m1")
    expect(res.rows).toBe(2)
    expect(res.newSource).toBe("exact")

    // 官方价：1M × 1 = 100 分
    row = db.prepare("SELECT cost_cents, cost_source FROM requests").get() as any
    expect(row.cost_cents).toBe(100)
    expect(row.cost_source).toBe("exact")
  })

  it("官方也查不到时退回未定价", () => {
    const db = memDb()
    insertRows(db, "m1", 1)
    upsertManualPrice(db, { model: "m1", input: 100, output: 200, cacheRead: 0, cacheWrite: 0 })
    repriceModel(db, tableOf({}), "m1")

    const res = restoreOfficialPrice(db, tableOf({}), "m1")
    expect(res.newSource).toBe("none")

    const row = db.prepare("SELECT cost_cents, cost_source FROM requests").get() as any
    expect(row.cost_cents).toBeNull()
    expect(row.cost_source).toBe("none")
  })

  it("不碰非 manual 来源的行", () => {
    const db = memDb()
    insertRows(db, "m1", 1)
    db.exec("UPDATE requests SET cost_cents = 777, cost_source = 'median'")

    const res = restoreOfficialPrice(db, tableOf({ m1: price(1) }), "m1")
    expect(res.rows).toBe(0)

    const row = db.prepare("SELECT cost_cents FROM requests").get() as any
    expect(row.cost_cents).toBe(777)
  })
})