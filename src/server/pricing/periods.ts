/**
 * DeepSeek 峰谷时段判定。
 *
 * 官方原文（api-docs.deepseek.com 定价页）：
 *   「空闲时段价格为高峰时段价格的一半。北京时间周一至周五（不含中国法定节假日）
 *     9:00 - 12:00、14:00 - 18:00 为高峰时段；其余时段，包括周末及中国法定节假日
 *     全天均为空闲时段。」
 *
 * 只有 DeepSeek 一家有这个机制，其它厂商要么单一价，要么差异来自服务层级
 * （Batch / Flex / Priority）而不是时间，所以规则写死在这里，不做通用抽象。
 *
 * ── 判断顺序（重要）──
 *
 * 1. 法定节假日  → 谷（优先级最高，哪怕落在周中）
 * 2. 调休上班日  → 按工作日算，再看时刻（周末但调休要上班）
 * 3. 周六周日    → 谷
 * 4. 工作日      → 看时刻：9-12、14-18 为峰，其余为谷
 *
 * ── 为什么不用「当前时间」──
 *
 * 判定必须用「记录的时间戳」，不是回填时的 now()。
 * 否则三周前的请求会按今天的时段算，历史全错。
 */

export type Period = "peak" | "offpeak"

/** 内置时段规则。目前只有 DeepSeek 中国区一条。 */
export interface PeriodRule {
  id: string
  timezone: string
  /** 高峰时段区间（本地时间，左闭右开） */
  peakHours: Array<[string, string]>
}

export const PERIOD_RULES: Record<string, PeriodRule> = {
  "deepseek-cn": {
    id: "deepseek-cn",
    timezone: "Asia/Shanghai",
    peakHours: [
      ["09:00", "12:00"],
      ["14:00", "18:00"],
    ],
  },
}

/**
 * 中国法定节假日（2026 年，国务院办公厅 2025-11-04 公告）。
 *
 * 每年公告后才确定下一年安排，所以要每年更新一次。
 * 表里只放「放假的日子」；调休上班日单独一张表。
 */
const HOLIDAYS: Record<number, string[]> = {
  2026: [
    // 元旦：1月1日至3日
    "2026-01-01", "2026-01-02", "2026-01-03",
    // 春节：2月15日至23日
    "2026-02-15", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19",
    "2026-02-20", "2026-02-21", "2026-02-22", "2026-02-23",
    // 清明节：4月4日至6日
    "2026-04-04", "2026-04-05", "2026-04-06",
    // 劳动节：5月1日至5日
    "2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05",
    // 端午节：6月19日至21日
    "2026-06-19", "2026-06-20", "2026-06-21",
    // 中秋节：9月25日至27日
    "2026-09-25", "2026-09-26", "2026-09-27",
    // 国庆节：10月1日至7日
    "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05",
    "2026-10-06", "2026-10-07",
  ],
}

/**
 * 调休上班日：本来该休息但因为调休要上班的日子，按工作日处理。
 * 这些日子官方会算高峰（如果不落在法定节假日里）。
 */
const MAKEUP_WORKDAYS: Record<number, string[]> = {
  2026: [
    "2026-01-04", // 元旦调休
    "2026-02-14", "2026-02-28", // 春节调休
    "2026-05-09", // 劳动节调休
    "2026-09-20", "2026-10-10", // 国庆调休
  ],
}

/** 用 IANA 时区把时间戳拆成「本地年月日 + 星期 + 时分」 */
interface LocalParts {
  date: string
  weekday: number // 0=周日
  minutes: number // 当天第几分钟
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function localParts(ts: number, timezone: string): LocalParts | null {
  if (!Number.isFinite(ts) || ts <= 0) return null

  let fmt = formatterCache.get(timezone)
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        weekday: "short",
      })
    } catch {
      return null
    }
    formatterCache.set(timezone, fmt)
  }

  const parts = fmt.formatToParts(new Date(ts))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ""

  const year = get("year")
  const month = get("month")
  const day = get("day")
  const hour = get("hour")
  const minute = get("minute")
  const wd = get("weekday")

  if (!year || !month || !day) return null

  const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  const weekday = WD[wd] ?? -1
  if (weekday < 0) return null

  const h = Number(hour) % 24
  const m = Number(minute)

  return {
    date: `${year}-${month}-${day}`,
    weekday,
    minutes: h * 60 + (Number.isFinite(m) ? m : 0),
  }
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number)
  return (h || 0) * 60 + (m || 0)
}

/** 这一天是不是法定节假日 */
export function isHoliday(date: string): boolean {
  const year = Number(date.slice(0, 4))
  return (HOLIDAYS[year] ?? []).includes(date)
}

/** 这一天是不是调休上班日 */
export function isMakeupWorkday(date: string): boolean {
  const year = Number(date.slice(0, 4))
  return (MAKEUP_WORKDAYS[year] ?? []).includes(date)
}

/**
 * 判定某个时间点落在高峰还是空闲。
 *
 * 传 null / 非法时间戳时返回 peak —— 宁可高估也不低估，
 * 和我们「未定价不写 0」是同一个原则。
 */
export function periodOf(ruleId: string | null, ts: number | null): Period {
  if (!ruleId) return "peak"
  const rule = PERIOD_RULES[ruleId]
  if (!rule) return "peak"
  if (ts === null) return "peak"

  const local = localParts(ts, rule.timezone)
  if (!local) return "peak"

  // 1. 法定节假日：全天谷价，优先于一切
  if (isHoliday(local.date)) return "offpeak"

  // 2. 调休上班日按工作日处理；3. 周末谷价
  const isWorkday = isMakeupWorkday(local.date) ? true : local.weekday >= 1 && local.weekday <= 5
  if (!isWorkday) return "offpeak"

  // 4. 工作日看时刻
  for (const [from, to] of rule.peakHours) {
    if (local.minutes >= minutesOf(from) && local.minutes < minutesOf(to)) return "peak"
  }
  return "offpeak"
}

/** 给测试和排查用：把某个时间戳的判定依据摊开 */
export function explainPeriod(ruleId: string | null, ts: number): {
  period: Period
  date: string | null
  weekday: number | null
  minutes: number | null
  holiday: boolean
  makeup: boolean
} {
  const rule = ruleId ? PERIOD_RULES[ruleId] : null
  if (!rule) {
    return { period: "peak", date: null, weekday: null, minutes: null, holiday: false, makeup: false }
  }
  const local = localParts(ts, rule.timezone)
  if (!local) {
    return { period: "peak", date: null, weekday: null, minutes: null, holiday: false, makeup: false }
  }
  return {
    period: periodOf(ruleId, ts),
    date: local.date,
    weekday: local.weekday,
    minutes: local.minutes,
    holiday: isHoliday(local.date),
    makeup: isMakeupWorkday(local.date),
  }
}

/** 当前支持的规则 id 列表，价格表里写别的会被忽略并告警 */
export function knownPeriodRules(): string[] {
  return Object.keys(PERIOD_RULES)
}
