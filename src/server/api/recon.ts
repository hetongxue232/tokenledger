import { Hono } from "hono"
import type { ReconResponse, ReconRow, ReconStatus, ReconConfidence } from "@/types"
import type { Db } from "../db/schema"
import { loadPriceTable, type PriceTable } from "../pricing/table"
import { backfillCosts, countPending } from "../pricing/backfill"
import { computeWindow } from "@/lib/window"
import { loadWindowConfig } from "../window-config"

function statusOf(diffPct: number | null): ReconStatus {
  if (diffPct === null) return "unbilled"
  const a = Math.abs(diffPct)
  if (a <= 2) return "ok"
  if (a <= 10) return "warn"
  return "fail"
}

interface AggRow {
  day: string
  model: string
  provider: string | null
  input: number
  output: number
  cache_read: number
  cache_write: number
  n: number
  cost: number
  unpriced_n: number
  sources: string | null
}

export function reconRoutes(db: Db) {
  const r = new Hono()

  let table: PriceTable = loadPriceTable()

  r.get("/", (c) => {
    // 没传范围时用全局统一口径
    const fallback = computeWindow(loadWindowConfig().mode)
    const to = c.req.query("to") ?? fallback.to
    const from = c.req.query("from") ?? fallback.from
    const vendor = c.req.query("vendor") ?? "all"

    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(from) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(to)) {
      return c.json({ error: "invalid_date_range", from, to }, 400)
    }
    if (from > to) return c.json({ error: "from_after_to", from, to }, 400)

    // 直接读入库时定好的成本，不再现算。价格改了历史也不会变。
    const agg = db
      .prepare(
        `SELECT day, model, provider,
           SUM(input_tokens) AS input, SUM(output_tokens) AS output,
           SUM(cache_read) AS cache_read, SUM(cache_write) AS cache_write,
           COUNT(*) AS n,
           COALESCE(SUM(cost_cents), 0) AS cost,
           SUM(CASE WHEN cost_cents IS NULL THEN 1 ELSE 0 END) AS unpriced_n,
           GROUP_CONCAT(DISTINCT cost_source) AS sources
         FROM requests
         WHERE day >= ? AND day <= ?
         GROUP BY day, model, provider
         ORDER BY day DESC, model ASC`
      )
      .all(from, to) as unknown as AggRow[]

    const filtered = vendor === "all" ? agg : agg.filter((a) => (a.provider ?? "").includes(vendor))

    const rows: ReconRow[] = filtered.map((a) => {
      const priced = a.unpriced_n === 0
      return {
        date: a.day,
        model: a.model,
        vendor: a.provider ?? "unknown",
        localCents: a.cost > 0 ? a.cost : null,
        billedCents: null,
        diffCents: null,
        diffPct: null,
        status: priced ? "pending_bill" : "unpriced",
        basis: "priced",
        confidence: confidenceOf(a.sources),
        requestCount: a.n,
        unpricedCount: a.unpriced_n,
        tokens: {
          input: a.input,
          output: a.output,
          cacheRead: a.cache_read,
          cacheWrite: a.cache_write,
        },
        reasons: priced
          ? ["按入库时的价格表算；尚未接入厂商账单"]
          : [a.unpriced_n + " 条记录在价格表里查不到，金额未计入"],
      }
    })

    const pricedRows = filtered.filter((a) => a.unpriced_n === 0)
    const totalCents = pricedRows.reduce((s, a) => s + a.cost, 0)
    const unpricedCount = filtered.reduce((s, a) => s + a.unpriced_n, 0)
    const unpricedTokens = filtered
      .filter((a) => a.unpriced_n > 0)
      .reduce((s, a) => s + a.input + a.output + a.cache_read + a.cache_write, 0)

    return c.json({
      from,
      to,
      rows,
      totals: { localCents: totalCents, billedCents: 0, diffCents: 0, diffPct: null },
      unpricedCount,
      unpricedTokens,
      billedSource: "missing",
      currency: table.currency,
      priceSource: table.source,
      priceVersion: table.version,
      pendingCostRows: countPending(db),
    } satisfies ReconResponse)
  })

  r.post("/reload-prices", (c) => {
    table = loadPriceTable()
    return c.json({
      ok: true,
      models: table.models.size,
      aliases: table.aliases.size,
      hasFallback: table.fallback !== null,
      currency: table.currency,
      version: table.version,
      rates: Object.fromEntries(table.rates),
      warnings: table.warnings,
      source: table.source,
      loadedAt: table.loadedAt,
    })
  })

  /** 给还没有成本的老记录补算。分批跑，可重复调用。 */
  r.post("/backfill", (c) => {
    const res = backfillCosts(db, table)
    return c.json({ ok: true, ...res, version: table.version })
  })

  return r
}

/** 把多个 cost_source 归并成一个置信度展示 */
function confidenceOf(sources: string | null): ReconConfidence {
  if (!sources) return "none"
  const set = new Set(sources.split(","))
  if (set.has("exact")) return "exact"
  if (set.has("alias")) return "alias"
  if (set.has("normalized")) return "normalized"
  if (set.has("median")) return "median"
  if (set.has("fallback")) return "fallback"
  return "none"
}