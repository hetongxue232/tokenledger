import { execFileSync } from "node:child_process"
import { describe, expect, it } from "vitest"
import { computeWindow, isWindowMode, localDateString, windowModeLabel } from "./window"

/** 用本地时间构造 Date（不是 UTC） */
function local(y: number, m: number, d: number, hh = 12, mm = 0): Date {
  return new Date(y, m - 1, d, hh, mm, 0, 0)
}

describe("localDateString 用本地时区", () => {
  it("按 getFullYear/getMonth/getDate 格式化", () => {
    expect(localDateString(local(2026, 12, 5))).toBe("2026-12-05")
  })

  it("个位数月份和日期补零", () => {
    expect(localDateString(local(2026, 1, 9))).toBe("2026-01-09")
  })

  it("和本地 getDate 一致，不受 UTC 影响", () => {
    const d = local(2026, 12, 5, 0, 30)
    const expectDay = String(d.getDate()).padStart(2, "0")
    expect(localDateString(d).slice(8)).toBe(expectDay)
  })
})

describe("computeWindow calendar-month", () => {
  it("从当月 1 号到今天", () => {
    const w = computeWindow("calendar-month", local(2026, 12, 5, 10))
    expect(w.from).toBe("2026-12-01")
    expect(w.to).toBe("2026-12-05")
    expect(w.dayCount).toBe(5)
    expect(w.periodDays).toBe(31)
    expect(w.elapsedDays).toBe(5)
    expect(w.remainingDays).toBe(26)
  })

  it("2 月天数按闰年算", () => {
    // 2028 是闰年
    const w = computeWindow("calendar-month", local(2028, 2, 10))
    expect(w.periodDays).toBe(29)
  })

  it("平年 2 月 28 天", () => {
    expect(computeWindow("calendar-month", local(2026, 2, 10)).periodDays).toBe(28)
  })

  it("月初 1 号只算 1 天", () => {
    const w = computeWindow("calendar-month", local(2026, 12, 1, 0, 5))
    expect(w.dayCount).toBe(1)
    expect(w.from).toBe("2026-12-01")
    expect(w.to).toBe("2026-12-01")
  })

  it("月末最后一天剩余 0 天", () => {
    const w = computeWindow("calendar-month", local(2026, 12, 31))
    expect(w.remainingDays).toBe(0)
    expect(w.dayCount).toBe(31)
  })
})

describe("computeWindow 滚动窗口", () => {
  it("滚动 7 天含今天", () => {
    const w = computeWindow("rolling-7d", local(2026, 12, 5))
    expect(w.from).toBe("2026-11-29")
    expect(w.to).toBe("2026-12-05")
    expect(w.dayCount).toBe(7)
  })

  it("滚动 30 天含今天", () => {
    const w = computeWindow("rolling-30d", local(2026, 12, 5))
    expect(w.from).toBe("2026-11-06")
    expect(w.dayCount).toBe(30)
  })

  it("滚动 90 天含今天", () => {
    const w = computeWindow("rolling-90d", local(2026, 12, 5))
    expect(w.dayCount).toBe(90)
    expect(w.to).toBe("2026-12-05")
  })

  it("跨月边界正确回溯", () => {
    // 3 月 1 日往前 30 天应落在 1 月
    const w = computeWindow("rolling-30d", local(2026, 3, 1))
    expect(w.from).toBe("2026-01-31")
  })

  it("滚动窗口没有剩余天数", () => {
    expect(computeWindow("rolling-30d", local(2026, 12, 5)).remainingDays).toBe(0)
  })
})

describe("模式校验", () => {
  it("认识四种口径", () => {
    expect(isWindowMode("calendar-month")).toBe(true)
    expect(isWindowMode("rolling-7d")).toBe(true)
    expect(isWindowMode("rolling-30d")).toBe(true)
    expect(isWindowMode("rolling-90d")).toBe(true)
  })

  it("拒绝乱写的值", () => {
    expect(isWindowMode("monthly")).toBe(false)
    expect(isWindowMode(null)).toBe(false)
    expect(isWindowMode(30)).toBe(false)
  })

  it("标签是中文", () => {
    expect(windowModeLabel("calendar-month")).toBe("本地日历月")
    expect(windowModeLabel("rolling-30d")).toBe("滚动 30 天")
  })

  it("遇到不认识的口径时原样返回，不崩", () => {
    // 兜底分支：老配置里可能有已废弃的写法
    expect(windowModeLabel("legacy-monthly" as never)).toBe("legacy-monthly")
  })
})

/**
 * 跨平台时区验证。
 *
 * 同一个 UTC 时刻在不同时区的「本地日期」不同，这必须体现出来：
 * 如果实现里偷偷用了 toISOString()，四个时区会得到同一个答案，测试就红。
 */
describe("跨时区（Windows / Linux / macOS 通用逻辑）", () => {
  const TZS: Array<{ tz: string; expectDate: string }> = [
    { tz: "Asia/Shanghai", expectDate: "2026-12-05" },
    { tz: "America/New_York", expectDate: "2026-12-04" },
    { tz: "Europe/London", expectDate: "2026-12-04" },
    { tz: "UTC", expectDate: "2026-12-04" },
  ]

  for (const { tz, expectDate } of TZS) {
    it(tz + " 下本地日期是 " + expectDate, () => {
      const code =
        "import{localDateString}from'./src/lib/window';" +
        "const ts=Date.UTC(2026,11,4,16,30);" +
        "process.stdout.write(localDateString(new Date(ts)))"
      const out = execFileSync("npx", ["tsx", "-e", code], {
        cwd: process.cwd(),
        env: { ...process.env, TZ: tz },
        encoding: "utf8",
        timeout: 60000,
      }).trim()
      expect(out).toBe(expectDate)
    })
  }
})