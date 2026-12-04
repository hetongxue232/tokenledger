import { describe, expect, it } from "vitest"
import { explainPeriod, isHoliday, isMakeupWorkday, periodOf } from "./periods"

/** 构造一个北京时间的时间戳 */
function bj(date: string, hh: number, mm = 0): number {
  const [y, mo, d] = date.split("-").map(Number)
  return Date.UTC(y, mo - 1, d, hh - 8, mm)
}

describe("periodOf 工作日", () => {
  const WORKDAY = "2026-12-02"

  it("9:00 起点算高峰", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 9, 0))).toBe("peak"))
  it("11:59 仍是高峰", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 11, 59))).toBe("peak"))
  it("12:00 转为空闲（左闭右开）", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 12, 0))).toBe("offpeak"))
  it("午休 13:00 空闲", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 13, 0))).toBe("offpeak"))
  it("14:00 进入下午高峰", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 14, 0))).toBe("peak"))
  it("17:59 仍是高峰", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 17, 59))).toBe("peak"))
  it("18:00 起空闲", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 18, 0))).toBe("offpeak"))
  it("深夜 3:00 空闲", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 3, 0))).toBe("offpeak"))
  it("8:59 还没到高峰", () => expect(periodOf("deepseek-cn", bj(WORKDAY, 8, 59))).toBe("offpeak"))
})

describe("periodOf 周末", () => {
  it("周六全天空闲", () => expect(periodOf("deepseek-cn", bj("2026-12-05", 10, 0))).toBe("offpeak"))
  it("周日全天空闲", () => expect(periodOf("deepseek-cn", bj("2026-12-06", 15, 0))).toBe("offpeak"))
})

describe("periodOf 法定节假日", () => {
  it("国庆 10/1 是周四也全天谷价", () => expect(periodOf("deepseek-cn", bj("2026-10-01", 10, 0))).toBe("offpeak"))
  it("春节 2/17 落在周中也谷价", () => expect(periodOf("deepseek-cn", bj("2026-02-17", 10, 0))).toBe("offpeak"))
  it("元旦 1/2 谷价", () => expect(periodOf("deepseek-cn", bj("2026-01-02", 10, 0))).toBe("offpeak"))
})

describe("periodOf 调休上班日", () => {
  it("调休周六按工作日算", () => {
    expect(isMakeupWorkday("2026-05-09")).toBe(true)
    expect(periodOf("deepseek-cn", bj("2026-05-09", 10, 0))).toBe("peak")
  })
  it("调休日午休仍空闲", () => expect(periodOf("deepseek-cn", bj("2026-05-09", 13, 0))).toBe("offpeak"))
})

describe("periodOf 兜底", () => {
  it("规则为 null 按高峰", () => expect(periodOf(null, bj("2026-12-05", 3, 0))).toBe("peak"))
  it("未知规则按高峰", () => expect(periodOf("no-such-rule", bj("2026-12-02", 10, 0))).toBe("peak"))
  it("时间戳 null 按高峰", () => expect(periodOf("deepseek-cn", null)).toBe("peak"))
  it("非法时间戳按高峰", () => {
    expect(periodOf("deepseek-cn", 0)).toBe("peak")
    expect(periodOf("deepseek-cn", NaN)).toBe("peak")
  })
})

describe("节假日表", () => {
  it("2026 元旦三天都在", () => {
    expect(isHoliday("2026-01-01")).toBe(true)
    expect(isHoliday("2026-01-02")).toBe(true)
    expect(isHoliday("2026-01-03")).toBe(true)
  })
  it("春节九天都在", () => {
    for (let d = 15; d <= 23; d++) expect(isHoliday("2026-02-" + d)).toBe(true)
  })
  it("普通工作日不在", () => expect(isHoliday("2026-12-02")).toBe(false))
  it("没收录年份不报错", () => expect(isHoliday("2019-10-01")).toBe(false))
})

describe("explainPeriod", () => {
  it("能摊开判定依据", () => {
    const e = explainPeriod("deepseek-cn", bj("2026-12-02", 10, 30))
    expect(e.period).toBe("peak")
    expect(e.date).toBe("2026-12-02")
    expect(e.weekday).toBe(3)
    expect(e.minutes).toBe(630)
    expect(e.holiday).toBe(false)
    expect(e.makeup).toBe(false)
  })
})
