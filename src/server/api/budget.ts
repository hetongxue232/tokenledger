import { Hono } from "hono"
import type { BudgetResponse, BudgetAlert, BudgetScope } from "@/types"
import type { Db } from "../db/schema"
import { loadPriceTable, type PriceTable } from "../pricing/table"
import { priceRow } from "../pricing/cost"
import { loadBudgetConfig, type BudgetConfig } from "../budget/config"

function localDate(d: Date): string {
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  )
}

function statusOf(used: number, limit: number, warnPct: number): BudgetScope["status"] {
  if (limit <= 0) return "ok"
  const pct = (used / limit) * 100
  if (pct >= 100) return "exceeded"
  if (pct >= warnPct) return "warn"
  return "ok"
}

/** 把订阅月费按天摊到本月已过去的天数上。返回值单位：分。 */
function accruedSubscriptionCents(monthlyCents: number, dayOfMonth: number, daysInMonth: number): number {
  if (monthlyCents <= 0 || daysInMonth <= 0) return 0
  return Math.round((monthlyCents * dayOfMonth) / daysInMonth)
}

interface UsageRow {
  model: string
  provider: string | null
  input: number
  output: number
  cache_read: number
  cache_write: number
  n: number
}

export function budgetRoutes(db: Db) {
  const r = new Hono()

  let priceTable: PriceTable = loadPriceTable()
  let budgetCfg: BudgetConfig = loadBudgetConfig()

  r.get("/", (c) => {
    const now = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), 1)
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const dayOfMonth = now.getDate()
    const daysLeft = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 864e5))
    const periodStart = localDate(start)
    const periodEnd = localDate(end)

    const usage = db
      .prepare(
        `SELECT model, provider,
           SUM(input_tokens) AS input, SUM(output_tokens) AS output,
           SUM(cache_read) AS cache_read, SUM(cache_write) AS cache_write,
           COUNT(*) AS n
         FROM requests
         WHERE day >= ? AND day < ?
         GROUP BY model, provider`
      )
      .all(periodStart, periodEnd) as unknown as UsageRow[]

    // 每个模型算出钱，再按服务商归类
    let totalMetered = 0
    let unpricedCount = 0
    const byVendor = new Map<string, number>()
    const byModel = new Map<string, number>()

    for (const u of usage) {
      const p = priceRow(priceTable, u.model, {
        input: u.input,
        output: u.output,
        cacheRead: u.cache_read,
        cacheWrite: u.cache_write,
      })
      if (p.costCents === null) {
        unpricedCount += u.n
        continue
      }
      totalMetered += p.costCents
      const v = u.provider ?? "unknown"
      byVendor.set(v, (byVendor.get(v) ?? 0) + p.costCents)
      byModel.set(u.model, (byModel.get(u.model) ?? 0) + p.costCents)
    }

    // 订阅摊销：月费按已过天数比例计入
    const subscriptions = budgetCfg.subscriptions.map((s) => {
      const monthlyCents = Math.round(s.月费 * 100)
      const accrued = accruedSubscriptionCents(monthlyCents, dayOfMonth, daysInMonth)
      return { name: s.名称, vendor: s.服务商, monthlyCents, accrued }
    })
    const totalSubscription = subscriptions.reduce((a, s) => a + s.accrued, 0)

    const used = totalMetered + totalSubscription
    const limit = budgetCfg.globalLimitCents
    const pct = limit > 0 ? Math.min(999, (used / limit) * 100) : 0

    // 按当前速度线性外推到月底
    const projected =
      limit > 0 && dayOfMonth > 0
        ? Math.round((used / dayOfMonth) * daysInMonth)
        : null

    const total: BudgetScope = {
      scope: "global",
      scopeValue: "全部",
      period: "monthly",
      limitCents: limit,
      warnPct: budgetCfg.warnPct,
      meteredCents: totalMetered,
      subscriptionCents: totalSubscription,
      usedCents: used,
      pct,
      status: statusOf(used, limit, budgetCfg.warnPct),
      daysLeft,
      projectedCents: projected,
    }

    const scopes: BudgetScope[] = []

    // 按服务商
    for (const [vendor, vLimit] of budgetCfg.byVendor) {
      const metered = byVendor.get(vendor) ?? 0
      const sub = subscriptions.filter((s) => s.vendor === vendor).reduce((a, s) => a + s.accrued, 0)
      const u = metered + sub
      scopes.push({
        scope: "vendor",
        scopeValue: vendor,
        period: "monthly",
        limitCents: vLimit,
        warnPct: budgetCfg.warnPct,
        meteredCents: metered,
        subscriptionCents: sub,
        usedCents: u,
        pct: vLimit > 0 ? Math.min(999, (u / vLimit) * 100) : 0,
        status: statusOf(u, vLimit, budgetCfg.warnPct),
        daysLeft,
        projectedCents: vLimit > 0 && dayOfMonth > 0 ? Math.round((u / dayOfMonth) * daysInMonth) : null,
      })
    }

    // 按项目（日志里的 cwd）
    if (budgetCfg.byProject.size > 0) {
      const projRows = db
        .prepare(
          `SELECT project_path, model, SUM(input_tokens) input, SUM(output_tokens) output,
             SUM(cache_read) cache_read, SUM(cache_write) cache_write
           FROM requests WHERE day >= ? AND day < ? GROUP BY project_path, model`
        )
        .all(periodStart, periodEnd) as unknown as Array<{
        project_path: string | null
        model: string
        input: number
        output: number
        cache_read: number
        cache_write: number
      }>

      const projCost = new Map<string, number>()
      for (const row of projRows) {
        const key = row.project_path ?? "未知项目"
        const p = priceRow(priceTable, row.model, {
          input: row.input,
          output: row.output,
          cacheRead: row.cache_read,
          cacheWrite: row.cache_write,
        })
        if (p.costCents === null) continue
        projCost.set(key, (projCost.get(key) ?? 0) + p.costCents)
      }

      for (const [proj, pLimit] of budgetCfg.byProject) {
        const u = projCost.get(proj) ?? 0
        scopes.push({
          scope: "project",
          scopeValue: proj,
          period: "monthly",
          limitCents: pLimit,
          warnPct: budgetCfg.warnPct,
          meteredCents: u,
          subscriptionCents: 0,
          usedCents: u,
          pct: pLimit > 0 ? Math.min(999, (u / pLimit) * 100) : 0,
          status: statusOf(u, pLimit, budgetCfg.warnPct),
          daysLeft,
          projectedCents: pLimit > 0 && dayOfMonth > 0 ? Math.round((u / dayOfMonth) * daysInMonth) : null,
        })
      }
    }

    // 提醒：根据当前状态推导，不做持久化（还没到那一步）
    const alerts: BudgetAlert[] = []
    if (total.status !== "ok" && limit > 0) {
      alerts.push({
        firedAt: now.toISOString(),
        scope: "global",
        scopeValue: "全部",
        level: total.status === "exceeded" ? "exceeded" : "warn",
        usedCents: used,
        limitCents: limit,
        delivered: true,
      })
    }
    for (const s of scopes) {
      if (s.status !== "ok" && s.limitCents > 0) {
        alerts.push({
          firedAt: now.toISOString(),
          scope: s.scope,
          scopeValue: s.scopeValue,
          level: s.status === "exceeded" ? "exceeded" : "warn",
          usedCents: s.usedCents,
          limitCents: s.limitCents,
          delivered: true,
        })
      }
    }

    return c.json({
      periodStart,
      periodEnd,
      total,
      scopes,
      alerts,
      unpricedCount,
      currency: priceTable.currency,
      priceSource: priceTable.source,
      budgetSource: budgetCfg.source,
    } satisfies BudgetResponse)
  })

  r.post("/reload-config", (c) => {
    priceTable = loadPriceTable()
    budgetCfg = loadBudgetConfig()
    return c.json({
      ok: true,
      priceModels: priceTable.models.size,
      currency: priceTable.currency,
      rates: Object.fromEntries(priceTable.rates),
      priceSource: priceTable.source,
      budgetSource: budgetCfg.source,
      globalLimitCents: budgetCfg.globalLimitCents,
      subscriptions: budgetCfg.subscriptions.length,
    })
  })

  return r
}