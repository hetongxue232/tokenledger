import { Hono } from "hono"
import type { Db } from "../db/schema"
import { loadPriceTable } from "../pricing/table"
import {
  deleteManualPrice,
  listManualPrices,
  upsertManualPrice,
  validateManualPrice,
} from "../pricing/manual"
import { repriceAllUnpriced, repriceByPeriod, repriceModel, restoreOfficialPrice } from "../pricing/reprice"
import { listAudit, recordAudit } from "../pricing/audit"

/**
 * 手工价接口。
 *
 * 录完价立刻重算那个模型，用户不用等 ingest。
 * 重算只补 cost_cents 为 null 的行，已定值的历史不动。
 */
export function pricesRoutes(db: Db) {
  const r = new Hono()

  r.get("/manual", (c) => {
    const rows = listManualPrices(db)
    return c.json({ count: rows.length, rows })
  })

  /**
   * 录入 / 更新一个模型的手工价。
   * 单位：每百万 token 多少计价币种（和 prices.json 一致）。
   */
  r.post("/manual", async (c) => {
    const raw = await c.req.json().catch(() => null)
    const parsed = validateManualPrice(raw)
    if (!parsed.ok) return c.json({ error: "invalid_price", message: parsed.error }, 400)

    const before = db
      .prepare("SELECT input, output, cache_read, cache_write FROM manual_prices WHERE model = ?")
      .get(parsed.value.model) as
      | { input: number; output: number; cache_read: number; cache_write: number }
      | undefined

    const saved = upsertManualPrice(db, parsed.value)

    recordAudit(db, "manual_set", {
      model: saved.model,
      detail: {
        before: before ?? null,
        after: {
          input: parsed.value.input,
          output: parsed.value.output,
          cacheRead: parsed.value.cacheRead,
          cacheWrite: parsed.value.cacheWrite,
        },
      },
    })

    const table = loadPriceTable()
    const reprice = repriceModel(db, table, saved.model)

    return c.json({ ok: true, price: saved, reprice })
  })

  /**
   * 删掉手工价。已经算好的历史金额不回滚。
   * 想连金额一起恢复成官方价，用 /manual/:model/restore。
   */
  r.delete("/manual/:model", (c) => {
    const model = decodeURIComponent(c.req.param("model"))
    const removed = deleteManualPrice(db, model)
    if (!removed) return c.json({ error: "not_found", model }, 404)
    recordAudit(db, "manual_delete", { model, detail: { reason: "delete_only" } })
    return c.json({ ok: true, model })
  })

  /**
   * 恢复官方价。
   *
   * 把曾经用手工价算过的记录，改回按官方价格表算，并删掉手工价。
   * 官方也查不到时会退回未定价，如实反映。
   */
  r.post("/manual/:model/restore", (c) => {
    const model = decodeURIComponent(c.req.param("model"))
    const table = loadPriceTable()
    const res = restoreOfficialPrice(db, table, model)
    deleteManualPrice(db, model)
    return c.json({ ok: true, ...res, currency: table.currency, priceVersion: table.version })
  })

  /** 审计日志 */
  r.get("/audit", (c) => {
    const model = c.req.query("model") ?? undefined
    const limit = Number(c.req.query("limit") ?? 50)
    return c.json({ rows: listAudit(db, { model, limit }) })
  })

  /**
   * 按峰谷重算历史（显式动作）。
   * 只有价格表里配了峰谷价的模型会被处理。会改已算过的金额，必须用户主动点。
   */
  r.post("/reprice-period", async (c) => {
    const body = await c.req.json().catch(() => ({}))
    const models = Array.isArray(body?.models) ? body.models.filter((m: unknown) => typeof m === "string") : undefined
    const table = loadPriceTable()

    if (table.periodModels.size === 0) {
      return c.json({ ok: false, error: "no_period_models", message: "价格表里没有配峰谷价的模型" }, 400)
    }

    const results = repriceByPeriod(db, table, { models })
    const before = results.reduce((s, x) => s + x.beforeCents, 0)
    const after = results.reduce((s, x) => s + x.afterCents, 0)

    return c.json({
      ok: true,
      currency: table.currency,
      priceVersion: table.version,
      beforeCents: before,
      afterCents: after,
      diffCents: after - before,
      results,
    })
  })

  /** 全部未定价模型一起重算 */
  r.post("/reprice", (c) => {
    const table = loadPriceTable()
    const results = repriceAllUnpriced(db, table)
    return c.json({
      ok: true,
      models: results.length,
      filled: results.reduce((s, x) => s + x.filled, 0),
      remaining: results.reduce((s, x) => s + x.remaining, 0),
      results,
    })
  })

  return r
}