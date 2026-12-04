import { DatabaseSync } from "node:sqlite"
import { describe, expect, it } from "vitest"
import { buildProviderPeers } from "./peers"
import { lookupPrice, type PriceTable, type ModelPrice } from "./table"

/** 造一个内存库，只建 requests 表用到的两列 */
function memDb(rows: Array<{ provider: string | null; model: string }>) {
  const db = new DatabaseSync(":memory:")
  db.exec(`CREATE TABLE requests (
    id INTEGER PRIMARY KEY,
    provider TEXT,
    model TEXT NOT NULL
  )`)
  const ins = db.prepare("INSERT INTO requests (provider, model) VALUES (?, ?)")
  for (const r of rows) ins.run(r.provider, r.model)
  return db
}

function price(input: number, output: number): ModelPrice {
  return {
    input,
    output,
    cacheRead: 0,
    cacheWrite: 0,
    hasCacheRead: false,
    hasCacheWrite: false,
  }
}

function table(models: Record<string, ModelPrice>): PriceTable {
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
    version: "test",
  }
}

describe("buildProviderPeers", () => {
  it("按 provider 归集模型，去重", () => {
    const db = memDb([
      { provider: "gw-a", model: "m1" },
      { provider: "gw-a", model: "m1" },
      { provider: "gw-a", model: "m2" },
      { provider: "gw-b", model: "m3" },
    ])
    const peers = buildProviderPeers(db)
    expect(peers.get("gw-a")).toEqual(["m1", "m2"])
    expect(peers.get("gw-b")).toEqual(["m3"])
  })

  it("provider 为 null 的行不进索引", () => {
    const db = memDb([{ provider: null, model: "orphan" }])
    expect(buildProviderPeers(db).size).toBe(0)
  })

  it("空库返回空 Map", () => {
    expect(buildProviderPeers(memDb([])).size).toBe(0)
  })
})

describe("中位价按 provider 分组（回归）", () => {
  const t = table({
    // 网关 A 的三个模型：便宜
    "a1": price(1, 1),
    "a2": price(2, 2),
    "a3": price(3, 3),
    // 网关 B 的三个模型：贵 10 倍
    "b1": price(10, 10),
    "b2": price(20, 20),
    "b3": price(30, 30),
  })

  it("未知模型只和同 provider 的模型类比", () => {
    const peersA = ["a1", "a2", "a3"]
    const m = lookupPrice(t, "a-unknown", "gw-a", peersA)
    expect(m.kind).toBe("median")
    // 中位在 1/2/3 之间，绝不该被网关 B 的 10/20/30 拉高
    expect(m.price!.input).toBeGreaterThanOrEqual(1)
    expect(m.price!.input).toBeLessThanOrEqual(3)
  })

  it("同一份价格表，换 provider 得到不同中位价", () => {
    const a = lookupPrice(t, "x", "gw-a", ["a1", "a2", "a3"])
    const b = lookupPrice(t, "x", "gw-b", ["b1", "b2", "b3"])
    expect(b.price!.input).toBeGreaterThan(a.price!.input)
  })

  it("peers 少于 3 个时不硬凑，返回 none", () => {
    const m = lookupPrice(t, "x", "gw-a", ["a1", "a2"])
    expect(m.kind).toBe("none")
    expect(m.price).toBeNull()
  })

  it("没有 peers 时不做中位价估算", () => {
    const m = lookupPrice(t, "x", "gw-a", null)
    expect(m.kind).toBe("none")
  })

  it("peers 里的模型在价格表查不到时，只算查得到的", () => {
    const m = lookupPrice(t, "x", "gw-a", ["a1", "missing-1", "missing-2"])
    // 只剩 1 个有效样本，不够 3 个
    expect(m.kind).toBe("none")
  })

  it("精确命中优先于中位价", () => {
    const m = lookupPrice(t, "a1", "gw-a", ["a1", "a2", "a3"])
    expect(m.kind).toBe("exact")
    expect(m.price!.input).toBe(1)
  })
})