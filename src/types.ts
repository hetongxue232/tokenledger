/** 未定价 = 价格表里查不到；待对账 = 算出了钱但还没有厂商账单可比 */
export type ReconStatus = "ok" | "warn" | "fail" | "unbilled" | "unpriced" | "pending_bill"

/** 这个金额是按哪一档价算出来的。越靠前越可信。 */
export type ReconConfidence = "exact" | "alias" | "normalized" | "median" | "fallback" | "none"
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
  /** 金额的可信度 */
  confidence?: ReconConfidence
  requestCount: number
  /** 这一天这个模型里有多少条没定上价 */
  unpricedCount?: number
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
  /** 价格表版本（文件内容哈希） */
  priceVersion?: string
  /** 还有多少行没算过成本，>0 就该跑一次回填 */
  pendingCostRows?: number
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
  /** 时间窗口口径，和统计页共用同一个设置 */
  windowLabel?: string
  windowMode?: string
  windowDayCount?: number
}
/* ---------- 统计聚合 ---------- */

/** 按天聚合的一行 */
export interface StatsDailyRow {
  day: string
  requests: number
  cost_cents: number
  unpriced: number
  input_tokens: number
  output_tokens: number
  cache_read: number
  cache_write: number
}

/** 按模型聚合的一行 */
export type StatsGroupId = "official" | "external"

export interface StatsGroupSummary {
  id: StatsGroupId
  label: string
  models: number
  requests: number
  costCents: number
  unpricedRequests: number
}

export interface StatsModelRow {
  model: string
  providers: string | null
  requests: number
  cost_cents: number
  unpriced: number
  input_tokens: number
  output_tokens: number
  cache_read: number
  cache_write: number
  first_day: string
  last_day: string
  /** 来源分组：官方模型 / 外部接入 */
  group?: StatsGroupId
  groupLabel?: string
}

export interface StatsDailyResponse {
  from: string
  to: string
  currency: string
  priceVersion: string
  basis: string
  totals: { days: number; requests: number; costCents: number; unpricedRequests: number }
  rows: StatsDailyRow[]
}

export interface StatsModelResponse {
  from: string
  to: string
  currency: string
  priceVersion: string
  basis: string
  totals: { models: number; requests: number; costCents: number; unpricedRequests: number }
  /** 官方 / 外部接入的分组小计 */
  groups?: StatsGroupSummary[]
  groupConfigSource?: string
  rows: StatsModelRow[]
}
/** 未定价模型清单的一行 */
export interface StatsUnpricedRow {
  model: string
  providers: string | null
  requests: number
  input_tokens: number
  output_tokens: number
  cache_read: number
  cache_write: number
  first_day: string
  last_day: string
}

export interface StatsUnpricedResponse {
  from: string
  to: string
  currency: string
  priceVersion: string
  hint: string
  totals: { models: number; requests: number; tokens: number }
  rows: StatsUnpricedRow[]
}
/** 按服务商聚合的一行 */
export interface StatsProviderRow {
  provider: string
  models: string
  modelCount: number
  requests: number
  cost_cents: number
  unpriced: number
  input_tokens: number
  output_tokens: number
  cache_read: number
  cache_write: number
  first_day: string
  last_day: string
  group: StatsGroupId
  groupLabel: string
}

export interface StatsProviderResponse {
  from: string
  to: string
  currency: string
  priceVersion: string
  basis: string
  totals: { providers: number; requests: number; costCents: number; unpricedRequests: number }
  groups: StatsGroupSummary[]
  rows: StatsProviderRow[]
}

/** 下钻明细：某个模型按服务商拆开 */
export interface StatsDetailRow {
  provider: string
  requests: number
  cost_cents: number
  unpriced: number
  input_tokens: number
  output_tokens: number
  cache_read: number
  cache_write: number
  first_day: string
  last_day: string
}

export interface StatsDetailResponse {
  from: string
  to: string
  model?: string
  provider?: string
  currency: string
  totals: { providers: number; requests: number; costCents: number }
  rows: StatsDetailRow[]
}
/** 统一时间窗口设置 */
export type WindowMode = "calendar-month" | "rolling-7d" | "rolling-30d" | "rolling-90d"

export interface WindowSetting {
  mode: WindowMode
  label: string
  source: string
  from: string
  to: string
  dayCount: number
  periodDays: number
  elapsedDays: number
  remainingDays: number
}

export interface WindowSettingsResponse {
  window: WindowSetting
  options: Array<{ value: WindowMode; label: string; description: string }>
}