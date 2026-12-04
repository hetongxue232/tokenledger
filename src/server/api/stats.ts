import { Hono } from "hono"
import type { Db } from "../db/schema"
import { loadPriceTable, type PriceTable } from "../pricing/table"
import { computeWindow } from "@/lib/window"
import { loadWindowConfig } from "../window-config"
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
    // 没传范围时用全局统一口径，和预算页保持一致
    const fallback = computeWindow(loadWindowConfig().mode)
    const to = c.req.query("to") ?? fallback.to
    const from = c.req.query("from") ?? fallback.from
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
  /**
   * 筛选条件。model 精确匹配，provider 用「包含」匹配
   * （写 openrouter 能命中 openrouter-pro、my-openrouter-gateway）。
   *
   * WHERE 子句在 SQL 里拼，不是前端过滤——这样 totals 和 groups 小计
   * 天然跟着筛选变，不会出现「表里少了行、汇总还是全量」的错位。
   */
  const buildFilter = (c: { req: { query: (k: string) => string | undefined } }) => {
    const clauses: string[] = []
    const params: string[] = []

    const model = c.req.query("model")
    if (model) {
      clauses.push("model = ?")
      params.push(model)
    }

    // provider 默认「包含」匹配，方便筛选框看一个网关族。
    // providerExact 给下钻用：从某个服务商行点进去必须精确，否则
    // 否则 gw 会把 gw-global 的钱算进来，明细合计和表头对不上。
    const providerExact = c.req.query("providerExact")
    const provider = c.req.query("provider")

    if (providerExact) {
      clauses.push("provider = ?")
      params.push(providerExact)
    } else if (provider) {
      clauses.push("provider LIKE ?")
      params.push("%" + provider + "%")
    }

    return {
      sql: clauses.length ? " AND " + clauses.join(" AND ") : "",
      params,
    }
  }

  r.get("/by-model", (c) => {
    const range = parseRange(c)
    if ("err" in range) return c.json({ error: range.err, from: range.from, to: range.to }, 400)
    const filter = buildFilter(c)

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
         WHERE day >= ? AND day <= ?` + filter.sql + `
         GROUP BY model
         ORDER BY cost_cents DESC`
      )
      .all(range.from, range.to, ...filter.params) as unknown as ByModelRow[]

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

  /**
   * GET /api/stats/by-provider?from&to&model&provider
   *
   * 按服务商聚合。同一个服务商下的模型合并成一行，
   * 用于「哪个网关最烧钱」这个视角。
   */
  r.get("/by-provider", (c) => {
    const range = parseRange(c)
    if ("err" in range) return c.json({ error: range.err, from: range.from, to: range.to }, 400)
    const filter = buildFilter(c)

    interface ByProviderRow {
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
    }

    const rows = db
      .prepare(
        `SELECT COALESCE(provider, '(未知)') AS provider,
           GROUP_CONCAT(DISTINCT model) AS models,
           COUNT(DISTINCT model) AS modelCount,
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
         WHERE day >= ? AND day <= ?` + filter.sql + `
         GROUP BY COALESCE(provider, '(未知)')
         ORDER BY cost_cents DESC`
      )
      .all(range.from, range.to, ...filter.params) as unknown as ByProviderRow[]

    const tagged = rows.map((x) => {
      const meta = classifyProviders(x.provider, groups)
      return { ...x, group: meta.id as GroupId, groupLabel: meta.label }
    })

    const groupSummary = (["official", "external"] as GroupId[]).map((id) => {
      const list = tagged.filter((x) => x.group === id)
      return {
        id,
        label: id === "official" ? OFFICIAL_LABEL : EXTERNAL_LABEL,
        providers: list.length,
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
        providers: tagged.length,
        requests: tagged.reduce((s, x) => s + x.requests, 0),
        costCents: tagged.reduce((s, x) => s + x.cost_cents, 0),
        unpricedRequests: tagged.reduce((s, x) => s + x.unpriced, 0),
      },
      groups: groupSummary,
      rows: tagged,
    })
  })

  /**
   * GET /api/stats/model-detail?model=X&from&to
   *
   * 下钻：某个模型按服务商拆开的明细行。
   * 点模型名时调这个，看到「哪个网关在跑这个模型、各花了多少」。
   */
  r.get("/model-detail", (c) => {
    const range = parseRange(c)
    if ("err" in range) return c.json({ error: range.err, from: range.from, to: range.to }, 400)

    const model = c.req.query("model")
    if (!model) return c.json({ error: "missing_model", message: "要传 model 参数" }, 400)

    const rows = db
      .prepare(
        `SELECT COALESCE(provider, '(未知)') AS provider,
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
         WHERE day >= ? AND day <= ? AND model = ?
         GROUP BY COALESCE(provider, '(未知)')
         ORDER BY cost_cents DESC`
      )
      .all(range.from, range.to, model) as unknown as Array<Record<string, unknown>>

    return c.json({
      from: range.from,
      to: range.to,
      model,
      currency: table.currency,
      totals: {
        providers: rows.length,
        requests: rows.reduce((s, x) => s + Number(x.requests), 0),
        costCents: rows.reduce((s, x) => s + Number(x.cost_cents), 0),
      },
      rows,
    })
  })

  /**
   * GET /api/stats/unpriced?from=YYYY-MM-DD&to=YYYY-MM-DD
   *
   * 未定价模型清单：价格表里查不到、金额留空的模型。
   *
   * 这些行不计入任何金额汇总，所以要单独列出来让人知道「钱漏在哪里」。
   * 按 provider + model 分组，方便看清楚是哪个网关的哪个模型没配价。
   */
  r.get("/unpriced", (c) => {
    const range = parseRange(c)
    if ("err" in range) return c.json({ error: range.err, from: range.from, to: range.to }, 400)

    interface UnpricedRow {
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

    const rows = db
      .prepare(
        `SELECT model,
           GROUP_CONCAT(DISTINCT provider) AS providers,
           COUNT(*) AS requests,
           SUM(input_tokens)  AS input_tokens,
           SUM(output_tokens) AS output_tokens,
           SUM(cache_read)    AS cache_read,
           SUM(cache_write)   AS cache_write,
           MIN(day) AS first_day,
           MAX(day) AS last_day
         FROM requests
         WHERE day >= ? AND day <= ? AND cost_cents IS NULL
         GROUP BY model
         ORDER BY requests DESC`
      )
      .all(range.from, range.to) as unknown as UnpricedRow[]

    const totalRequests = rows.reduce((s, x) => s + x.requests, 0)
    const totalTokens = rows.reduce(
      (s, x) => s + x.input_tokens + x.output_tokens + x.cache_read + x.cache_write,
      0
    )

    return c.json({
      from: range.from,
      to: range.to,
      currency: table.currency,
      priceVersion: table.version,
      /** 清单里的模型建议怎么补：改 config/prices.json 加一条即可 */
      hint: "把模型名加进 config/prices.json 的「模型」里，重启后端或调 POST /api/recon/reload-prices 就能补算",
      totals: {
        models: rows.length,
        requests: totalRequests,
        tokens: totalTokens,
      },
      rows,
    })
  })

  return r
}