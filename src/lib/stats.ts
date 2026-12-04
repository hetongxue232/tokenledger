import type { StatsDailyRow, StatsModelRow } from "@/types"

/**
 * 统计页用到的纯计算，和 React 无关，方便单测。
 *
 * 单独拆出来的原因：排序 + 累计占比这条最容易出错——
 * 第一版把累计值在数据加载时算死，排序后整列自相矛盾。
 * 见 withCumulative 的注释。
 */

export type SortDir = "asc" | "desc"

export interface DailyRow extends StatsDailyRow {
  /** 输入 + 输出，表格里合并显示 */
  tokens: number
  /** 占总额百分比 */
  share: number
}

export interface ModelRow extends StatsModelRow {
  tokens: number
  share: number
  /** 累计占比：从第一行加到当前行 */
  cum: number
}

/** 带 share 的按天行 */
export function decorateDaily(rows: StatsDailyRow[], totalCents: number): DailyRow[] {
  return rows.map((r) => ({
    ...r,
    tokens: r.input_tokens + r.output_tokens,
    share: totalCents > 0 ? (r.cost_cents / totalCents) * 100 : 0,
  }))
}

/** 带 share 的按模型行（cum 先按传入顺序算，排序后要重算） */
export function decorateModel(rows: StatsModelRow[], totalCents: number): ModelRow[] {
  let acc = 0
  return rows.map((r) => {
    const share = totalCents > 0 ? (r.cost_cents / totalCents) * 100 : 0
    acc += share
    return { ...r, tokens: r.input_tokens + r.output_tokens, share, cum: acc }
  })
}

/** 通用排序：字符串用 localeCompare，数字直接减 */
export function sortRows<T>(rows: T[], key: keyof T | null, dir: SortDir): T[] {
  if (!key) return rows.slice()
  const out = rows.slice()
  out.sort((a, b) => {
    const x = a[key]
    const y = b[key]
    const cmp =
      typeof x === "string" || typeof y === "string"
        ? String(x).localeCompare(String(y))
        : Number(x) - Number(y)
    return dir === "desc" ? -cmp : cmp
  })
  return out
}

/**
 * 按当前显示顺序重算累计占比。
 *
 * 这是回归测试守的那条：
 * 累计占比必须跟着排序走。用返回行原本的 cum 值再排序，会出现
 * 「占比 0.0% 但累计 100.0%」这种自相矛盾。
 */
export function withCumulative<T extends { share: number }>(rows: T[]): Array<T & { cum: number }> {
  let acc = 0
  return rows.map((r) => {
    acc += r.share
    return { ...r, cum: acc }
  })
}

/** 累计占比到 99.5% 以上的行，界面上标绿表示「后面的可以忽略」 */
export function isCumulativeComplete(cum: number): boolean {
  return cum >= 99.5
}

/** 前 N 名的合计占比 */
export function topShare(rows: Array<{ share: number }>, n: number): number {
  return rows.slice(0, n).reduce((s, r) => s + r.share, 0)
}

/** 缓存读占该行全部 token 的比例，用来判断命中率 */
export function cacheRatio(row: { cache_read: number; tokens: number }): number {
  const all = row.cache_read + row.tokens
  return all > 0 ? (row.cache_read / all) * 100 : 0
}