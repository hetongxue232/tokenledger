/** 未定价 = 价格表里查不到；待对账 = 算出了钱但还没有厂商账单可比 */
export type ReconStatus = "ok" | "warn" | "fail" | "unbilled" | "unpriced" | "pending_bill"
export type DiffBasis = "priced" | "unpriced" | "bill_only"

export interface ReconRow {
  date: string
  model: string
  vendor: string
  localCents: number | null
  billedCents: number | null
  diffCents: number | null
  diffPct: number | null
  status: ReconStatus
  basis: DiffBasis
  requestCount: number
  /** 原始 token 用量。没接价格时，这是唯一能看见的数。 */
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number }
  reasons: string[]
}

export interface ReconResponse {
  from: string
  to: string
  rows: ReconRow[]
  totals: {
    localCents: number
    billedCents: number
    diffCents: number
    diffPct: number | null
  }
  unpricedCount: number
  unpricedTokens: number
  billedSource: "configured" | "missing"
  /** 金额用哪种钱，例如 CNY */
  currency?: string
  /** 价格表文件路径，方便排查为什么算不出钱 */
  priceSource?: string
  priceLoadedAt?: string
}

export type BudgetStatus = "ok" | "warn" | "exceeded"

export interface BudgetScope {
  scope: "global" | "project" | "api_key" | "vendor"
  scopeValue: string
  period: "daily" | "weekly" | "monthly"
  limitCents: number
  warnPct: number
  meteredCents: number
  subscriptionCents: number
  usedCents: number
  pct: number
  status: BudgetStatus
  daysLeft: number
  projectedCents: number | null
}

export interface BudgetAlert {
  firedAt: string
  scope: string
  scopeValue: string
  level: "warn" | "exceeded"
  usedCents: number
  limitCents: number
  delivered: boolean
}

export interface BudgetResponse {
  periodStart: string
  periodEnd: string
  total: BudgetScope
  scopes: BudgetScope[]
  alerts: BudgetAlert[]
  unpricedCount: number
  /** 金额用哪种钱，例如 CNY */
  currency?: string
  priceSource?: string
  budgetSource?: string
}