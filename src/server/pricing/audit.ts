import type { Db } from "../db/schema"

/**
 * 价格审计日志。
 *
 * 记什么：
 * - manual_set     手工录价 / 改价
 * - manual_delete  删除手工价
 * - reprice        录价后补算
 * - backfill       全量回填
 *
 * 只增不改。用来回答「这条记录的金额是哪来的」。
 */

export type AuditAction = "manual_set" | "manual_delete" | "reprice" | "backfill" | "period_reprice"

export interface AuditEntry {
  id: number
  at: number
  action: AuditAction
  model: string | null
  detail: string | null
  rows_affected: number
}

export function recordAudit(
  db: Db,
  action: AuditAction,
  opts: { model?: string | null; detail?: unknown; rowsAffected?: number } = {}
): void {
  try {
    db.prepare(
      "INSERT INTO price_audit (at, action, model, detail, rows_affected) VALUES (?,?,?,?,?)"
    ).run(
      Date.now(),
      action,
      opts.model ?? null,
      opts.detail === undefined ? null : JSON.stringify(opts.detail),
      opts.rowsAffected ?? 0
    )
  } catch (e) {
    // 审计写失败不能拖垮主流程，但要吼一声
    console.warn("[审计] 写入失败: " + (e as Error).message)
  }
}

export function listAudit(db: Db, opts: { model?: string; limit?: number } = {}): AuditEntry[] {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500)
  if (opts.model) {
    return db
      .prepare("SELECT * FROM price_audit WHERE model = ? ORDER BY at DESC, id DESC LIMIT ?")
      .all(opts.model, limit) as unknown as AuditEntry[]
  }
  return db
    .prepare("SELECT * FROM price_audit ORDER BY at DESC, id DESC LIMIT ?")
    .all(limit) as unknown as AuditEntry[]
}