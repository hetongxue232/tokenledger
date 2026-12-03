import { Hono } from "hono"
import type { ReconResponse, ReconRow, ReconStatus } from "@/types"
import type { Db } from "../db/schema"

/** 按差额百分比给一行定状态：2% 以内算对上了，2–10% 提醒，超过 10% 报错。 */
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

    // 价格表和账单都还没接，所以金额一律留空（null），状态标成「仅本地」。
    // 这里绝对不能填 0：看着像「不花钱」，其实会让总账悄悄少算。
    const rows: ReconRow[] = filtered.map((a) => ({
      date: a.day,
      model: a.model,
      vendor: a.provider ?? "unknown",
      localCents: null,
      billedCents: null,
      diffCents: null,
      diffPct: null,
      status: statusOf(null),
      basis: "unpriced",
      requestCount: a.n,
      tokens: {
        input: a.input,
        output: a.output,
        cacheRead: a.cache_read,
        cacheWrite: a.cache_write,
      },
      reasons: ["价格表与账单源未接入，当前只统计 token 用量"],
    }))

    return c.json({
      from,
      to,
      rows,
      totals: { localCents: 0, billedCents: 0, diffCents: 0, diffPct: null },
      unpricedCount: rows.reduce((s, x) => s + x.requestCount, 0),
      unpricedTokens: filtered.reduce(
        (s, a) => s + a.input + a.output + a.cache_read + a.cache_write,
        0
      ),
      billedSource: "missing",
    } satisfies ReconResponse)
  })

  return r
}