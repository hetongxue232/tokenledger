import type { PriceTable, PriceMatch, ModelPrice } from "./table"
import { lookupPrice } from "./table"

/**
 * 算一个请求要花多少钱，结果单位是「分」（整数）。
 *
 * 为什么用分：浮点数算钱会出现 0.30000000000000004 这种尾巴，
 * 累加几千行之后账就对不上了。
 */

export interface TokenCounts {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/** 计价过程中值得记下来的异常，方便以后排查「为什么这个数是这个」 */
export type CostFlag =
  | "cache_price_assumed"
  | "cache_write_assumed"
  | "median_price"
  | "peak"
  | "offpeak"

export interface CostResult {
  /** 金额（分）。null = 没定价，不是 0 */
  cents: number | null
  /** 用的是哪一档价 */
  kind: PriceMatch["kind"]
  /** 命中的是价格表里哪个键 */
  matchedKey?: string
  /** 这一笔算得干不干净 */
  flags: CostFlag[]
  /** 分时定价时落在哪个时段；单一价模型为 undefined */
  period?: "peak" | "offpeak"
}

/**
 * 算一笔账。
 *
 * 缓存价如果价格表里没写，就拿输入价顶上——因为缓存读的本质就是复用输入，
 * 顶替出来的数字偏保守（略高），比当 0 算更安全。
 */
export function computeCost(
  table: PriceTable,
  model: string,
  tokens: TokenCounts,
  provider: string | null = null,
  peers: string[] | null = null,
  manual: Map<string, ModelPrice> | null = null,
  ts: number | null = null
): CostResult {
  const match = lookupPrice(table, model, provider, peers, manual, ts)
  if (!match.price) {
    return { cents: null, kind: "none", flags: [] }
  }

  const p = match.price
  const flags: CostFlag[] = []

  // 缓存读：没写就用输入价，并打标
  let cacheReadRate = p.cacheRead
  if (!p.hasCacheRead && tokens.cacheRead > 0) {
    cacheReadRate = p.input
    flags.push("cache_price_assumed")
  }

  // 缓存写：同上
  let cacheWriteRate = p.cacheWrite
  if (!p.hasCacheWrite && tokens.cacheWrite > 0) {
    cacheWriteRate = p.input
    flags.push("cache_write_assumed")
  }

  if (match.kind === "median") flags.push("median_price")
  // 分时定价：把时段记进 flags，方便事后按 SQL 查「多少按谷价算的」
  if (match.period) flags.push(match.period)

  const amount =
    (tokens.input * p.input +
      tokens.output * p.output +
      tokens.cacheRead * cacheReadRate +
      tokens.cacheWrite * cacheWriteRate) /
    1_000_000

  // 四舍五入到分。加 1e-9 是因为浮点在 .5 边界上偶尔往下掉。
  return {
    cents: Math.round(amount * 100 + 1e-9),
    kind: match.kind,
    matchedKey: match.matchedKey,
    flags,
    period: match.period,
  }
}

export interface PricedRow extends TokenCounts {
  model: string
  costCents: number | null
  matchKind: PriceMatch["kind"]
  matchedKey?: string
}

export function priceRow(
  table: PriceTable,
  model: string,
  tokens: TokenCounts,
  provider: string | null = null,
  peers: string[] | null = null,
  manual: Map<string, ModelPrice> | null = null,
  ts: number | null = null
): PricedRow {
  const r = computeCost(table, model, tokens, provider, peers, manual, ts)
  return {
    model,
    ...tokens,
    costCents: r.cents,
    matchKind: r.kind,
    matchedKey: r.matchedKey,
  }
}

/** 汇总多行。未定价的行不进金额，只单独报告。 */
export function sumCosts(rows: PricedRow[]): {
  cents: number
  unpricedRows: number
  unpricedTokens: number
} {
  let cents = 0
  let unpricedRows = 0
  let unpricedTokens = 0

  for (const r of rows) {
    if (r.costCents === null) {
      unpricedRows++
      unpricedTokens += r.input + r.output + r.cacheRead + r.cacheWrite
    } else {
      cents += r.costCents
    }
  }

  return { cents, unpricedRows, unpricedTokens }
}