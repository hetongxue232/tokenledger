import type { Db } from "../db/schema"
import { computeCost } from "./cost"
import { buildProviderPeers } from "./peers"
import type { PriceTable } from "./table"
import { loadManualPrices } from "./manual"

/**
 * 给某个模型重新算价。
 *
 * 只动 cost_cents 为 null 的行——已经算过的绝不改，历史定值原则不变。
 *
 * 录完价马上调这个，用户立刻能看到金额出现、未定价列表少一行，
 * 不用等下次 ingest 或手动跑 backfill。
 */
export interface RepriceResult {
  model: string
  filled: number
  remaining: number
}

export function repriceModel(db: Db, table: PriceTable, model: string): RepriceResult {
  const rows = db
    .prepare(
      `SELECT id, provider, input_tokens, output_tokens, cache_read, cache_write
       FROM requests WHERE model = ? AND cost_cents IS NULL`
    )
    .all(model) as unknown as Array<{
    id: number
    provider: string | null
    input_tokens: number
    output_tokens: number
    cache_read: number
    cache_write: number
  }>

  if (rows.length === 0) return { model, filled: 0, remaining: 0 }

  const manual = loadManualPrices(db)
  const peers = buildProviderPeers(db)
  const update = db.prepare(
    "UPDATE requests SET cost_cents=?, cost_source=?, price_version=?, cost_flags=? WHERE id=?"
  )

  let filled = 0
  let remaining = 0

  db.exec("BEGIN")
  try {
    for (const r of rows) {
      const cost = computeCost(
        table,
        model,
        {
          input: r.input_tokens,
          output: r.output_tokens,
          cacheRead: r.cache_read,
          cacheWrite: r.cache_write,
        },
        r.provider,
        peers.get(r.provider ?? "") ?? null,
        manual
      )

      if (cost.cents === null) {
        remaining++
        continue
      }

      update.run(cost.cents, cost.kind, table.version, cost.flags.length ? cost.flags.join(",") : null, r.id)
      filled++
    }
    db.exec("COMMIT")
  } catch (e) {
    db.exec("ROLLBACK")
    throw e
  }

  return { model, filled, remaining }
}

/** 不只一个模型时用这个 */
export function repriceAllUnpriced(db: Db, table: PriceTable): RepriceResult[] {
  const models = db
    .prepare("SELECT DISTINCT model FROM requests WHERE cost_cents IS NULL")
    .all() as Array<{ model: string }>

  return models.map((m) => repriceModel(db, table, m.model))
}
