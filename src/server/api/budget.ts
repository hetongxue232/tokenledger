import { Hono } from "hono"
import type { BudgetResponse, BudgetScope } from "@/types"

export const budgetRoutes = new Hono()

/** 本地日期 → YYYY-MM-DD。不能用 toISOString，那会按 UTC 切日，把月初算到上月底。 */
function localDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

function emptyScope(): BudgetScope {
  return {
    scope: "global",
    scopeValue: "全部",
    period: "monthly",
    limitCents: 0,
    warnPct: 90,
    meteredCents: 0,
    subscriptionCents: 0,
    usedCents: 0,
    pct: 0,
    // limit=0 时不判 warn/exceeded，避免除零和假告警
    status: "ok",
    daysLeft: 0,
    projectedCents: null,
  }
}

/** 空实现：返回真实结构，未配置预算。接 M3 后读 budgets 表。 */
function emptyBudget(): BudgetResponse {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), 1)
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const daysLeft = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 864e5))

  return {
    periodStart: localDate(start),
    periodEnd: localDate(end),
    total: { ...emptyScope(), daysLeft },
    scopes: [],
    alerts: [],
    unpricedCount: 0,
  }
}

budgetRoutes.get("/", (c) => c.json(emptyBudget()))
