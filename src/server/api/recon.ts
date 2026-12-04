import { Hono } from "hono"
import type { ReconResponse, ReconRow, ReconStatus } from "@/types"
import type { Db } from "../db/schema"
import { loadPriceTable, type PriceTable } from "../pricing/table"
import { priceRow, sumCosts } from "../pricing/cost"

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
}

export function reconRoutes(db: Db) {
  const r = new Hono()

  // 价格表在启动时读一次；换文件要重启，避免每条请求都读盘
  let table: PriceTable = loadPriceTable()

  r.get("/", (c) => {
    const to = c.req.query("to") ?? new Date().toISOString().slice(0, 10)
    const from = c.req.query("from") ?? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)
    const vendor = c.req.query("vendor") ?? "all"

    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(from) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(to)) {
      return c.json({ error: "invalid_date_range", from, to }, 400)
    }
    if (from > to) return c.json({ error: "from_after_to", from, to }, 400)

    const agg = db
      .prepare(
        `SELECT day, model, provider,
           SUM(input_tokens) AS input, SUM(output_tokens) AS output,
           SUM(cache_read) AS cache_read, SUM(cache_write) AS cache_write,
           COUNT(*) AS n
         FROM requests
         WHERE day >= ? AND day <= ?
         GROUP BY day, model, provider
         ORDER BY day DESC, model ASC`
      )
      .all(from, to) as unknown as AggRow[]

    const filtered = vendor === "all" ? agg : agg.filter((a) => (a.provider ?? "").includes(vendor))

    const priced = filtered.map((a) => {
      const tokens = {
        input: a.input,
        output: a.output,
        cacheRead: a.cache_read,
        cacheWrite: a.cache_write,
      }
      return { agg: a, ...priceRow(table, a.model, tokens) }
    })

    // 商家账单还没接，所以「厂商账单」一律为空。差额也只能是空的。
    const rows: ReconRow[] = priced.map((p) => ({
      date: p.agg.day,
      model: p.agg.model,
      vendor: p.agg.provider ?? "unknown",
      localCents: p.costCents,
      billedCents: null,
      diffCents: null,
      diffPct: null,
      status: p.costCents === null ? "unpriced" : "pending_bill",
      basis: "priced",
      requestCount: p.agg.n,
      tokens: {
        input: p.agg.input,
        output: p.agg.output,
        cacheRead: p.agg.cache_read,
        cacheWrite: p.agg.cache_write,
      },
      reasons: [
        p.costCents === null
          ? "价格表里查不到这个模型（" + p.matchKind + "），金额留空"
          : "按本地价格表估算；尚未接入厂商账单，无法对账",
      ],
    }))

    const totals = sumCosts(priced)

    return c.json({
      from,
      to,
      rows,
      totals: {
        localCents: totals.cents,
        billedCents: 0,
        diffCents: 0,
        diffPct: null,
      },
      unpricedCount: totals.unpricedRows,
      unpricedTokens: totals.unpricedTokens,
      billedSource: "missing",
      currency: table.currency,
      priceSource: table.source,
      priceLoadedAt: table.loadedAt,
    })
  })

  /** 手动重载价格表，改完 JSON 不用重启也能生效 */
  r.post("/reload-prices", (c) => {
    table = loadPriceTable()
    return c.json({
      ok: true,
      models: table.models.size,
      aliases: table.aliases.size,
      hasFallback: table.fallback !== null,
      currency: table.currency,
      rates: Object.fromEntries(table.rates),
      warnings: table.warnings,
      source: table.source,
      loadedAt: table.loadedAt,
    })
  })

  return r
}