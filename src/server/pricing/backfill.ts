import type { Db } from "../db/schema"
import type { PriceTable } from "./table"
import { computeCost } from "./cost"
import { buildProviderPeers } from "./peers"
import { loadManualPrices } from "./manual"
import { recordAudit } from "./audit"

/**
 * 回填：给没有成本的老记录补算。
 *
 * 只补 cost_cents 还是 null 的行。已经算过的绝不动——
 * 这是整个账本可信的前提：入库之后金额就定了，不再随价格表漂移。
 *
 * 分批做，每批一个事务。中途被打断，下次接着从断点继续；
 * 重复跑一万次结果都一样。
 */

export interface BackfillResult {
  /** 这一轮补了多少行 */
  filled: number
  /** 还剩多少行没补 */
  remaining: number
  /** 补不上的（价格表也查不到），保持 null */
  unpriced: number
  /** 跑了多少批 */
  batches: number
}

interface PendingRow {
  id: number
  model: string
  provider: string | null
  ts: number
  input_tokens: number
  output_tokens: number
  cache_read: number
  cache_write: number
}

const BATCH = 1000

export function backfillCosts(
  db: Db,
  table: PriceTable,
  opts: { batchSize?: number; maxBatches?: number } = {}
): BackfillResult {
  const batchSize = opts.batchSize ?? BATCH
  const maxBatches = opts.maxBatches ?? 1000
  // 只挑「从没算过」的行（cost_source 为空）。
  // 算过但没定价的行 cost_source 是 'none'，不会被反复挑出来，
  // 否则那几行会让循环永远转不完。
  const select = db.prepare(
    `SELECT id, model, provider, ts, input_tokens, output_tokens, cache_read, cache_write
     FROM requests WHERE cost_cents IS NULL AND cost_source IS NULL LIMIT ?`
  )
  const update = db.prepare(
    "UPDATE requests SET cost_cents=?, cost_source=?, price_version=?, cost_flags=? WHERE id=?"
  )
  const countLeft = db.prepare(
    "SELECT COUNT(*) AS n FROM requests WHERE cost_cents IS NULL AND cost_source IS NULL"
  )

  // 同 provider 的中位价兜底需要这份索引
  const peers = buildProviderPeers(db)
  // 手工录的价也要参与
  const manual = loadManualPrices(db)

  let filled = 0
  let unpriced = 0
  let batches = 0

  const stmtAny = select as unknown as { all: (n: number) => PendingRow[] }

  while (batches < maxBatches) {
    const rows = stmtAny.all(batchSize)
    if (rows.length === 0) break
    batches++

    db.exec("BEGIN")
    try {
      for (const r of rows) {
        const cost = computeCost(
          table,
          r.model,
          {
            input: r.input_tokens,
            output: r.output_tokens,
            cacheRead: r.cache_read,
            cacheWrite: r.cache_write,
          },
          r.provider,
          peers.get(r.provider ?? "") ?? null,
          manual,
          r.ts
        )

        if (cost.cents === null) {
          // 查不到价。标成 'none' 表示「算过了但没价」，
          // 和「还没算」（cost_source 为 null）区分开。
          update.run(null, "none", table.version, null, r.id)
          unpriced++
        } else {
          update.run(
            cost.cents,
            cost.kind,
            table.version,
            cost.flags.length ? cost.flags.join(",") : null,
            r.id
          )
          filled++
        }
      }
      db.exec("COMMIT")
    } catch (e) {
      db.exec("ROLLBACK")
      throw e
    }

    if (rows.length < batchSize) break
  }

  const left = countLeft.get() as { n: number }

  recordAudit(db, "backfill", {
    detail: { filled, unpriced, batches, priceVersion: table.version },
    rowsAffected: filled,
  })

  return { filled, remaining: left.n, unpriced, batches }
}

/** 有多少行还没算过成本 */
export function countPending(db: Db): number {
  const r = db.prepare("SELECT COUNT(*) AS n FROM requests WHERE cost_cents IS NULL").get() as { n: number }
  return r.n
}