import type { PriceTable, PriceMatch } from "./table"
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

/** 百万 token 单价 × token 数 → 计价币种金额；再 × 100 → 最小的分 */
export function costCents(tokens: TokenCounts, price: PriceMatch): number | null {
  if (!price.price) return null

  const p = price.price
  const amount =
    (tokens.input * p.input +
      tokens.output * p.output +
      tokens.cacheRead * p.cacheRead +
      tokens.cacheWrite * p.cacheWrite) /
    1_000_000

  // 四舍五入到分。加 1e-9 是因为浮点在 .5 边界上偶尔会往下掉。
  return Math.round(amount * 100 + 1e-9)
}

export interface PricedRow extends TokenCounts {
  model: string
  costCents: number | null
  matchKind: PriceMatch["kind"]
  matchedKey?: string
}

export function priceRow(table: PriceTable, model: string, tokens: TokenCounts): PricedRow {
  const match = lookupPrice(table, model)
  return {
    model,
    ...tokens,
    costCents: costCents(tokens, match),
    matchKind: match.kind,
    matchedKey: match.matchedKey,
  }
}

/** 汇总多行。有未定价的行时，总额只算已定价的部分，并单独报告漏了多少。 */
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