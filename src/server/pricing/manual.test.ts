import { DatabaseSync } from "node:sqlite"
import { describe, expect, it } from "vitest"
import {
  deleteManualPrice,
  listManualPrices,
  loadManualPrices,
  upsertManualPrice,
  validateManualPrice,
} from "./manual"
import { lookupPrice, type ModelPrice, type PriceTable } from "./table"

function memDb() {
  const db = new DatabaseSync(":memory:")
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

describe("validateManualPrice", () => {
  it("接受合法输入", () => {
    const r = validateManualPrice({ model: "m", input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1 })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.input).toBe(1)
  })

  it("model 为空时拒绝", () => {
    const r = validateManualPrice({ model: "  ", input: 1, output: 2 })
    expect(r.ok).toBe(false)
  })

  it("负数拒绝", () => {
    const r = validateManualPrice({ model: "m", input: -1, output: 2 })
    expect(r.ok).toBe(false)
  })

  it("非数字拒绝", () => {
    const r = validateManualPrice({ model: "m", input: "abc", output: 2 })
    expect(r.ok).toBe(false)
  })

  it("缓存价可以省略，默认 0", () => {
    const r = validateManualPrice({ model: "m", input: 1, output: 2 })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.cacheRead).toBe(0)
      expect(r.value.cacheWrite).toBe(0)
    }
  })
})

describe("手工价增删查", () => {
  it("写入后能读出来", () => {
    const db = memDb()
    upsertManualPrice(db, { model: "m1", input: 1, output: 2, cacheRead: 0, cacheWrite: 0 })
    const all = loadManualPrices(db)
    expect(all.get("m1")?.input).toBe(1)
    expect(all.get("m1")?.output).toBe(2)
  })

  it("同一个模型再写是更新不是新增", () => {
    const db = memDb()
    upsertManualPrice(db, { model: "m1", input: 1, output: 2, cacheRead: 0, cacheWrite: 0 })
    upsertManualPrice(db, { model: "m1", input: 5, output: 9, cacheRead: 0, cacheWrite: 0 })
    expect(listManualPrices(db)).toHaveLength(1)
    expect(loadManualPrices(db).get("m1")?.input).toBe(5)
  })

  it("删除生效", () => {
    const db = memDb()
    upsertManualPrice(db, { model: "m1", input: 1, output: 2, cacheRead: 0, cacheWrite: 0 })
    expect(deleteManualPrice(db, "m1")).toBe(true)
    expect(loadManualPrices(db).size).toBe(0)
  })

  it("删不存在的返回 false", () => {
    expect(deleteManualPrice(memDb(), "nope")).toBe(false)
  })
})

describe("查价优先级（回归）", () => {
  const manual = new Map([["priced-both", price(99)], ["only-manual", price(7)]])
  const t = tableOf({ "priced-both": price(1) })

  it("官方有价时用官方，不用手工", () => {
    const m = lookupPrice(t, "priced-both", null, null, manual)
    expect(m.kind).toBe("exact")
    expect(m.price!.input).toBe(1)
  })

  it("官方没价时才用手工", () => {
    const m = lookupPrice(t, "only-manual", null, null, manual)
    expect(m.kind).toBe("manual")
    expect(m.price!.input).toBe(7)
  })

  it("都没有时仍然返回 none", () => {
    const m = lookupPrice(t, "nothing", null, null, manual)
    expect(m.kind).toBe("none")
  })

  it("不传 manual 时行为不变", () => {
    const m = lookupPrice(t, "only-manual", null, null, null)
    expect(m.kind).toBe("none")
  })
})