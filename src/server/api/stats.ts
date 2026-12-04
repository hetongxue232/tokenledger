import { Hono } from "hono"
import type { Db } from "../db/schema"
import { loadPriceTable, type PriceTable } from "../pricing/table"
import {
  classifyProviders,
  loadGroupConfig,
  OFFICIAL_LABEL,
  EXTERNAL_LABEL,
  type GroupConfig,
  type GroupId,
} from "../stats/groups"

/**
 * 聚合统计。
 *
 * 和 /api/recon 的区别：recon 是「对账视角」（本地 vs 账单），这里只是
 * 把库里已经定值的成本按不同维度分组数一遍。不算新价格，不比账单。
 *
 * 口径说明：
 * - 金额直接 SUM(cost_cents)，也就是入库那一刻定的值
 * - cost_cents 为 null 的行算「未定价」，单独计数，不进金额
 */

interface DailyRow {
  day: string
  requests: number
  cost_cents: number
  unpriced: number
  input_tokens: number
  output_tokens: number
  cache_read: number
  cache_write: number
}

interface ByModelRow {
  model: string
  providers: string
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

const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/

export function statsRoutes(db: Db) {
  const r = new Hono()

  let table: PriceTable = loadPriceTable()
  let groups: GroupConfig = loadGroupConfig()

  /** 日期参数校验，和 /api/recon 一模一样 */
  const parseRange = (c: { req: { query: (k: string) => string | undefined } }) => {
    const to = c.req.query("to") ?? new Date().toISOString().slice(0, 10)
    const from = c.req.query("from") ?? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) return { err: "invalid_date_range" as const, from, to }
    if (from > to) return { err: "from_after_to" as const, from, to }
    return { from, to }
  }

  /**
   * GET /api/stats/daily?from=YYYY-MM-DD&to=YYYY-MM-DD
   *
   * 按天聚合：每天的请求数、总金额、token 用量。
   * 只算已定值的 cost_cents，未定价的单独计数。
   */
  r.get("/daily", (c) => {
    const range = parseRange(c)
    if ("err" in range) return c.json({ error: range.err, from: range.from, to: range.to }, 400)

    const rows = db
      .prepare(
        `SELECT day,
           COUNT(*) AS requests,
           COALESCE(SUM(cost_cents), 0) AS cost_cents,
           SUM(CASE WHEN cost_cents IS NULL THEN 1 ELSE 0 END) AS unpriced,
           SUM(input_tokens)  AS input_tokens,
           SUM(output_tokens) AS output_tokens,
           SUM(cache_read)    AS cache_read,
           SUM(cache_write)   AS cache_write
         FROM requests
         WHERE day >= ? AND day <= ?
         GROUP BY day
         ORDER BY day ASC`
      )
      .all(range.from, range.to) as unknown as DailyRow[]

    const totalCents = rows.reduce((s, x) => s + x.cost_cents, 0)
    const totalRequests = rows.reduce((s, x) => s + x.requests, 0)
    const totalUnpriced = rows.reduce((s, x) => s + x.unpriced, 0)

    return c.json({
      from: range.from,
      to: range.to,
      currency: table.currency,
      priceVersion: table.version,
      /** 口径：金额是入库时定好的，不随价格表变化 */
      basis: "stored_cost",
      totals: {
        days: rows.length,
        requests: totalRequests,
        costCents: totalCents,
        unpricedRequests: totalUnpriced,
      },
      rows,
    })
  })

  /**
   * GET /api/stats/by-model?from=YYYY-MM-DD&to=YYYY-MM-DD
   *
   * 按模型聚合：每个模型的请求数、总金额、token 用量、起止日期。
   */
  r.get("/by-model", (c) => {
    const range = parseRange(c)
    if ("err" in range) return c.json({ error: range.err, from: range.from, to: range.to }, 400)

    const rows = db
      .prepare(
        `SELECT model,
           GROUP_CONCAT(DISTINCT provider) AS providers,
           COUNT(*) AS requests,
           COALESCE(SUM(cost_cents), 0) AS cost_cents,
           SUM(CASE WHEN cost_cents IS NULL THEN 1 ELSE 0 END) AS unpriced,
           SUM(input_tokens)  AS input_tokens,
           SUM(output_tokens) AS output_tokens,
           SUM(cache_read)    AS cache_read,
           SUM(cache_write)   AS cache_write,
           MIN(day) AS first_day,
           MAX(day) AS last_day
         FROM requests
         WHERE day >= ? AND day <= ?
         GROUP BY model
         ORDER BY cost_cents DESC`
      )
      .all(range.from, range.to) as unknown as ByModelRow[]

    // 给每一行打上来源分组：官方 / 外部接入
    const tagged = rows.map((x) => {
      const meta = classifyProviders(x.providers, groups)
      return { ...x, group: meta.id as GroupId, groupLabel: meta.label }
    })

    const totalCents = tagged.reduce((s, x) => s + x.cost_cents, 0)
    const totalRequests = tagged.reduce((s, x) => s + x.requests, 0)
    const totalUnpriced = tagged.reduce((s, x) => s + x.unpriced, 0)

    // 分组小计。占比和累计占比交给前端按组各自算，这里只给金额和计数。
    const groupSummary = (["official", "external"] as GroupId[]).map((id) => {
      const list = tagged.filter((x) => x.group === id)
      return {
        id,
        label: id === "official" ? OFFICIAL_LABEL : EXTERNAL_LABEL,
        models: list.length,
        requests: list.reduce((s, x) => s + x.requests, 0),
        costCents: list.reduce((s, x) => s + x.cost_cents, 0),
        unpricedRequests: list.reduce((s, x) => s + x.unpriced, 0),
      }
    })

    return c.json({
      from: range.from,
      to: range.to,
      currency: table.currency,
      priceVersion: table.version,
      basis: "stored_cost",
      totals: {
        models: tagged.length,
        requests: totalRequests,
        costCents: totalCents,
        unpricedRequests: totalUnpriced,
      },
      groups: groupSummary,
      groupConfigSource: groups.source,
      rows: tagged,
    })
  })

  return r
}