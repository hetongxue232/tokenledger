import { Hono } from "hono"
import type { BudgetResponse, BudgetScope } from "@/types"
import type { Db } from "../db/schema"

function localDate(d: Date): string {
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  )
}

function scopeOf(usedCents: number, limitCents: number): BudgetScope["status"] {
  if (limitCents <= 0) return "ok"
  const pct = (usedCents / limitCents) * 100
  if (pct >= 100) return "exceeded"
  if (pct >= 90) return "warn"
  return "ok"
}

export function budgetRoutes(db: Db) {
  const r = new Hono()

  r.get("/", (c) => {
    const now = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), 1)
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    const daysLeft = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 864e5))

    // 预算表还没接，上限一直是 0。上限为 0 时不判「超支」，
    // 否则每次打开都会弹一个假警报。
    const total: BudgetScope = {
      scope: "global",
      scopeValue: "全部",
      period: "monthly",
      limitCents: 0,
      warnPct: 90,
      meteredCents: 0,
      subscriptionCents: 0,
      usedCents: 0,
      pct: 0,
      status: "ok",
      daysLeft,
      projectedCents: null,
    }

    return c.json({
      periodStart: localDate(start),
      periodEnd: localDate(end),
      total,
      scopes: [],
      alerts: [],
      unpricedCount: 0,
    } satisfies BudgetResponse)
  })

  return r
}