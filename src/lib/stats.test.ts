import { describe, expect, it } from "vitest"
import {
  cacheRatio,
  decorateDaily,
  decorateModel,
  isCumulativeComplete,
  sortRows,
  topShare,
  withCumulative,
  type DailyRow,
  type ModelRow,
} from "./stats"
import type { StatsDailyRow, StatsModelRow } from "@/types"

const dailyRow = (day: string, cents: number): StatsDailyRow => ({
  day,
  requests: 1,
  cost_cents: cents,
  unpriced: 0,
  input_tokens: 10,
  output_tokens: 5,
  cache_read: 100,
  cache_write: 0,
})

const modelRow = (model: string, cents: number): StatsModelRow => ({
  model,
  providers: "p",
  requests: 1,
  cost_cents: cents,
  unpriced: 0,
  input_tokens: 10,
  output_tokens: 5,
  cache_read: 100,
  cache_write: 0,
  first_day: "2026-12-01",
  last_day: "2026-12-02",
})

describe("decorateDaily", () => {
  it("算出 tokens 和占比", () => {
    const [r] = decorateDaily([dailyRow("2026-12-01", 250)], 1000)
    expect(r.tokens).toBe(15)
    expect(r.share).toBeCloseTo(25, 6)
  })

  it("总额为 0 时占比是 0，不除零", () => {
    const [r] = decorateDaily([dailyRow("2026-12-01", 0)], 0)
    expect(r.share).toBe(0)
  })
})

describe("withCumulative", () => {
  it("按传入顺序累加", () => {
    const out = withCumulative([{ share: 50 }, { share: 30 }, { share: 20 }])
    expect(out.map((r) => r.cum)).toEqual([50, 80, 100])
  })

  it("空数组不炸", () => {
    expect(withCumulative([])).toEqual([])
  })
})

/**
 * 回归测试：排序后累计占比必须跟着当前顺序走。
 *
 * 真实踩过的坑：第一版在加载数据时把 cum 算死，点表头排序后
 * 行被重排但 cum 没变，出现「占比 0.0% 累计 100.0%」这种矛盾显示。
 */
describe("排序后累计占比（回归）", () => {
  const raw = [modelRow("big", 800), modelRow("mid", 150), modelRow("small", 50)]
  const total = 1000

  it("按金额降序时，累计单调递增且末尾等于 100", () => {
    const decorated = decorateModel(raw, total)
    const sorted = sortRows(decorated, "cost_cents", "desc")
    const withCum = withCumulative(sorted) as ModelRow[]

    expect(withCum.map((r) => r.cum)).toEqual([80, 95, 100])
    // 单调不减
    for (let i = 1; i < withCum.length; i++) {
      expect(withCum[i].cum).toBeGreaterThanOrEqual(withCum[i - 1].cum)
    }
    expect(withCum.at(-1)!.cum).toBeCloseTo(100, 6)
  })

  it("按金额升序时，累计从最小开始重新累加，不会出现首行 100%", () => {
    const decorated = decorateModel(raw, total)
    const sorted = sortRows(decorated, "cost_cents", "asc")
    const withCum = withCumulative(sorted) as ModelRow[]

    expect(withCum[0].model).toBe("small")
    expect(withCum[0].cum).toBeCloseTo(5, 6)
    expect(withCum.at(-1)!.cum).toBeCloseTo(100, 6)
    // 关键断言：不能拿原顺序的 cum 硬套
    expect(withCum[0].cum).not.toBeCloseTo(100, 1)
  })

  it("换排序方向后，最后一行的累计永远是 100", () => {
    const decorated = decorateModel(raw, total)
    for (const dir of ["asc", "desc"] as const) {
      const sorted = sortRows(decorated, "cost_cents", dir)
      const withCum = withCumulative(sorted) as ModelRow[]
      expect(withCum.at(-1)!.cum).toBeCloseTo(100, 6)
    }
  })

  it("直接对已带 cum 的行重排而不重算，会得到矛盾结果（说明为什么必须重算）", () => {
    const decorated = decorateModel(raw, total) // cum: 80, 95, 100
    const sorted = sortRows(decorated, "cost_cents", "asc") // 变成 small, mid, big
    // 不重算：small 行的 cum 还是 100，而 share 只有 5
    expect(sorted[0].model).toBe("small")
    expect(sorted[0].cum).toBe(100)
    expect(sorted[0].share).toBeCloseTo(5, 6)
    // 重算之后才对
    const fixed = withCumulative(sorted) as ModelRow[]
    expect(fixed[0].cum).toBeCloseTo(5, 6)
  })
})

describe("sortRows", () => {
  const rows: DailyRow[] = decorateDaily(
    [dailyRow("2026-12-03", 300), dailyRow("2026-12-01", 100), dailyRow("2026-12-02", 200)],
    600
  )

  it("按日期字符串升序", () => {
    expect(sortRows(rows, "day", "asc").map((r) => r.day)).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ])
  })

  it("按金额数字降序", () => {
    expect(sortRows(rows, "cost_cents", "desc").map((r) => r.cost_cents)).toEqual([300, 200, 100])
  })

  it("key 为 null 时原样返回且不改原数组", () => {
    const out = sortRows(rows, null, "asc")
    expect(out).toEqual(rows)
    expect(out).not.toBe(rows)
  })
})

describe("辅助计算", () => {
  it("topShare 取前 N 名合计", () => {
    expect(topShare([{ share: 50 }, { share: 30 }, { share: 20 }], 2)).toBe(80)
    expect(topShare([{ share: 50 }], 5)).toBe(50)
  })

  it("累计到 99.5% 以上算完成", () => {
    expect(isCumulativeComplete(99.4)).toBe(false)
    expect(isCumulativeComplete(99.5)).toBe(true)
    expect(isCumulativeComplete(100)).toBe(true)
  })

  it("缓存命中率", () => {
    expect(cacheRatio({ cache_read: 90, tokens: 10 })).toBe(90)
    expect(cacheRatio({ cache_read: 0, tokens: 0 })).toBe(0)
  })
})
