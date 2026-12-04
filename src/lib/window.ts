/**
 * 统一时间窗口。
 *
 * 以前预算页按「本地日历月」，统计页按「滚动 30 天」，两个页面的数字永远对不上，
 * 用户会以为哪里算错了。现在两边都读同一份配置，口径只有一个。
 *
 * ── 为什么不用 toISOString() ──
 *
 * toISOString() 返回 UTC 时间。北京时间（UTC+8）凌晨 0-8 点之间，
 * UTC 还停在前一天，于是「今天」被算成昨天，整个窗口前移一天。
 * 西半球时区（UTC-5 等）反过来，晚上会算成明天。
 *
 * 所以全部改用 getFullYear / getMonth / getDate —— 这三个方法按
 * 运行环境的本地时区计算，Windows / Linux / macOS 行为一致。
 *
 * ── 为什么不用 new Date("2026-12-05") ──
 *
 * 纯日期字符串按 ISO 规范会被解析成 UTC 零点。在西半球时区再取
 * getDate() 会退一天。所有日期运算都用 new Date(y, m, d) 构造，那是本地时间。
 */

export type WindowMode = "calendar-month" | "rolling-7d" | "rolling-30d" | "rolling-90d"

export const WINDOW_MODES: Array<{
  value: WindowMode
  label: string
  description: string
}> = [
  {
    value: "calendar-month",
    label: "本地日历月",
    description: "当月 1 号到今天，每月 1 号自动归零，和账单周期一致",
  },
  {
    value: "rolling-7d",
    label: "滚动 7 天",
    description: "含今天在内往前 7 天，每天都在滑动",
  },
  {
    value: "rolling-30d",
    label: "滚动 30 天",
    description: "含今天在内往前 30 天，看近一个月的用量",
  },
  {
    value: "rolling-90d",
    label: "滚动 90 天",
    description: "含今天在内往前 90 天，看季度趋势",
  },
]

export const DEFAULT_WINDOW_MODE: WindowMode = "calendar-month"

export function isWindowMode(v: unknown): v is WindowMode {
  return typeof v === "string" && WINDOW_MODES.some((m) => m.value === v)
}

export function windowModeLabel(mode: WindowMode): string {
  return WINDOW_MODES.find((m) => m.value === mode)?.label ?? mode
}

/** 本地时区的 YYYY-MM-DD。绝不用 toISOString。 */
export function localDateString(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return y + "-" + m + "-" + day
}

export interface WindowRange {
  mode: WindowMode
  label: string
  /** 含 */
  from: string
  /** 含 */
  to: string
  /** 窗口天数（含首尾） */
  dayCount: number
  /** calendar-month 时是本月总天数，滚动窗口等于 dayCount */
  periodDays: number
  /** calendar-month 时已过天数，滚动窗口等于 dayCount */
  elapsedDays: number
  /** calendar-month 时剩余天数，滚动窗口为 0 */
  remainingDays: number
}

/**
 * 按本地时区算窗口。
 *
 * 日期加减一律走 new Date(y, m, d - n)，那是本地时间构造，
 * 遇到月末、闰年、夏令时都由运行时自己归一化，不用手写进位。
 */
export function computeWindow(mode: WindowMode, now: Date = new Date()): WindowRange {
  const to = localDateString(now)

  if (mode === "calendar-month") {
    const y = now.getFullYear()
    const m = now.getMonth()
    const first = new Date(y, m, 1)
    const periodDays = new Date(y, m + 1, 0).getDate()
    const elapsedDays = now.getDate()
    return {
      mode,
      label: windowModeLabel(mode),
      from: localDateString(first),
      to,
      dayCount: elapsedDays,
      periodDays,
      elapsedDays,
      remainingDays: Math.max(0, periodDays - elapsedDays),
    }
  }

  const n = mode === "rolling-7d" ? 7 : mode === "rolling-30d" ? 30 : 90
  // 含今天，所以往前推 n-1 天
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1))
  return {
    mode,
    label: windowModeLabel(mode),
    from: localDateString(start),
    to,
    dayCount: n,
    periodDays: n,
    elapsedDays: n,
    remainingDays: 0,
  }
}
