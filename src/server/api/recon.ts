import { Hono } from "hono"
import type { ReconResponse, ReconRow, ReconStatus } from "@/types"

export const reconRoutes = new Hono()

/** 空实现：返回真实结构，数据为空。接 M3 后换成 SQLite 查询。 */
function emptyRecon(from: string, to: string): ReconResponse {
  return {
    from,
    to,
    rows: [],
    totals: { localCents: 0, billedCents: 0, diffCents: 0, diffPct: null },
    unpricedCount: 0,
    unpricedTokens: 0,
    // 还没配账单源 —— 前端据此显示红条，而不是伪造「已对上」
    billedSource: "missing",
  }
}

reconRoutes.get("/", (c) => {
  const to = c.req.query("to") ?? new Date().toISOString().slice(0, 10)
  const from =
    c.req.query("from") ?? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)

  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return c.json({ error: "invalid_date_range", from, to }, 400)
  }
  if (from > to) {
    return c.json({ error: "from_after_to", from, to }, 400)
  }

  return c.json(emptyRecon(from, to))
})
