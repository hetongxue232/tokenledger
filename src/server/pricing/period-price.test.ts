import { describe, expect, it } from "vitest"
import { computeCost } from "./cost"
import { lookupPrice, type ModelPrice, type PriceTable } from "./table"

function bj(date: string, hh: number, mm = 0): number {
  const [y, mo, d] = date.split("-").map(Number)
  return Date.UTC(y, mo - 1, d, hh - 8, mm)
}

function price(input: number, output: number): ModelPrice {
  return { input, output, cacheRead: input / 10, cacheWrite: 0, hasCacheRead: true, hasCacheWrite: true }
}

/** 造一个含分时定价的表：deepseek-flash 峰 2/8，谷 1/4 */
function tableWithPeak(): PriceTable {
  const peak = price(2, 8)
  const offpeak = price(1, 4)
  return {
    models: new Map([["deepseek-flash", peak]]),
    periodModels: new Map([["deepseek-flash", { ruleId: "deepseek-cn", peak, offpeak }]]),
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

/** 1M 输入 + 500K 输出 */
const TOKENS = { input: 1_000_000, output: 500_000, cacheRead: 0, cacheWrite: 0 }

describe("峰谷价查表", () => {
  it("工作日 10 点命中峰价", () => {
    const m = lookupPrice(tableWithPeak(), "deepseek-flash", null, null, null, bj("2026-12-02", 10, 0))
    expect(m.kind).toBe("exact")
    expect(m.period).toBe("peak")
    expect(m.price!.input).toBe(2)
  })

  it("周六命中谷价", () => {
    const m = lookupPrice(tableWithPeak(), "deepseek-flash", null, null, null, bj("2026-12-05", 10, 0))
    expect(m.period).toBe("offpeak")
    expect(m.price!.input).toBe(1)
  })

  it("没有时间戳时按峰价（宁可高估）", () => {
    const m = lookupPrice(tableWithPeak(), "deepseek-flash")
    expect(m.period).toBe("peak")
    expect(m.price!.input).toBe(2)
  })

  it("非分时模型不受时间戳影响", () => {
    const t = tableWithPeak()
    t.models.set("gpt-4o", price(3, 6))
    const a = lookupPrice(t, "gpt-4o", null, null, null, bj("2026-12-02", 10, 0))
    const b = lookupPrice(t, "gpt-4o", null, null, null, bj("2026-12-05", 3, 0))
    expect(a.period).toBeUndefined()
    expect(a.price!.input).toBe(b.price!.input)
  })
})

describe("峰谷计价金额", () => {
  it("峰价：1M×2 + 0.5M×8 = 6 元 = 600 分", () => {
    const c = computeCost(tableWithPeak(), "deepseek-flash", TOKENS, null, null, null, bj("2026-12-02", 10, 0))
    expect(c.cents).toBe(600)
    expect(c.flags).toContain("peak")
  })

  it("谷价是峰价的一半：300 分", () => {
    const c = computeCost(tableWithPeak(), "deepseek-flash", TOKENS, null, null, null, bj("2026-12-05", 10, 0))
    expect(c.cents).toBe(300)
    expect(c.flags).toContain("offpeak")
  })

  it("同一份 token，峰谷金额严格两倍关系", () => {
    const peak = computeCost(tableWithPeak(), "deepseek-flash", TOKENS, null, null, null, bj("2026-12-02", 15, 0))
    const off = computeCost(tableWithPeak(), "deepseek-flash", TOKENS, null, null, null, bj("2026-12-06", 15, 0))
    expect(peak.cents).toBe(off.cents! * 2)
  })

  it("flags 里只有时段，不掺别的", () => {
    const c = computeCost(tableWithPeak(), "deepseek-flash", TOKENS, null, null, null, bj("2026-12-02", 10, 0))
    expect(c.flags).toEqual(["peak"])
  })
})

describe("手工价不分时段", () => {
  it("官方有分时价时手工价不覆盖（官方优先）", () => {
    const manual = new Map([["deepseek-flash", price(100, 200)]])
    const peak = computeCost(tableWithPeak(), "deepseek-flash", TOKENS, null, null, manual, bj("2026-12-02", 10, 0))
    expect(peak.cents).toBe(600)
    expect(peak.period).toBe("peak")
  })

  it("官方无价的模型用手工价时不套时段", () => {
    const t = tableWithPeak()
    const manual = new Map([["unknown-model", price(3, 6)]])
    const a = computeCost(t, "unknown-model", TOKENS, null, null, manual, bj("2026-12-02", 10, 0))
    const b = computeCost(t, "unknown-model", TOKENS, null, null, manual, bj("2026-12-06", 3, 0))
    expect(a.cents).toBe(b.cents)
    expect(a.kind).toBe("manual")
    expect(a.flags).not.toContain("peak")
    expect(a.flags).not.toContain("offpeak")
  })
})