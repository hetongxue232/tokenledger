import { stat } from "node:fs/promises"
import { parseDshFile, discoverSessionFiles, type DshUsage } from "./dsh"
import type { Db } from "../db/schema"
import type { PriceTable } from "../pricing/table"
import { computeCost } from "../pricing/cost"
import { buildProviderPeers } from "../pricing/peers"
import { loadManualPrices } from "../pricing/manual"

export interface IngestResult {
  files: number
  parsed: number
  inserted: number
  skipped: number
  errors: string[]
}

/** 把时间戳转成「你所在时区的日期」。不能用 toISOString，那样会按 UTC 切日，
 *  凌晨的记录会掉到前一天去。 */
export function localDay(ts: number): string {
  const d = new Date(ts)
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  )
}

const INSERT = `INSERT OR IGNORE INTO requests
  (source, dedupe_key, session_id, seq, ts, day, provider, model,
   input_tokens, output_tokens, cache_read, cache_write, total_tokens,
   project_path, ts_source, ingested_at,
   cost_cents, cost_source, price_version, cost_flags)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`

/**
 * 写库，顺便把成本算好一起存。
 *
 * 成本在入库这一刻定值，之后价格表怎么改都不动它——
 * 这样历史账本才是稳的，才谈得上对账。
 */
export function ingestRows(
  db: Db,
  rows: DshUsage[],
  table: PriceTable | null = null
): { inserted: number; skipped: number } {
  const stmt = db.prepare(INSERT)
  const now = Date.now()
  let inserted = 0
  let skipped = 0

  // 中位价兜底要「同 provider 类比」，先把 provider→模型 的索引捞出来
  const peers = table ? buildProviderPeers(db) : null
  // 手工录的价也要参与，否则录完对新数据不生效
  const manual = table ? loadManualPrices(db) : null

  db.exec("BEGIN")
  try {
    for (const r of rows) {
      const cost = table
        ? computeCost(
            table,
            r.model,
            {
              input: r.inputTokens,
              output: r.outputTokens,
              cacheRead: r.cacheReadTokens,
              cacheWrite: r.cacheWriteTokens,
            },
            r.provider,
            peers?.get(r.provider ?? "") ?? null,
            manual,
            r.ts
          )
        : null

      const res = stmt.run(
        "dsh",
        r.dedupeKey,
        r.sessionId,
        r.seq,
        r.ts,
        localDay(r.ts),
        r.provider,
        r.model,
        r.inputTokens,
        r.outputTokens,
        r.cacheReadTokens,
        r.cacheWriteTokens,
        r.totalTokens,
        r.projectPath,
        r.timestampSource,
        now,
        cost?.cents ?? null,
        cost?.kind ?? null,
        table?.version ?? null,
        cost && cost.flags.length ? cost.flags.join(",") : null
      )
      if (Number(res.changes) > 0) inserted++
      else skipped++
    }
    db.exec("COMMIT")
  } catch (e) {
    db.exec("ROLLBACK")
    throw e
  }
  return { inserted, skipped }
}

/**
 * 扫描所有日志文件并写进数据库。
 *
 * 压缩过的文件没法从中间接着读，所以做法是：先看文件大小和修改时间，
 * 没变就直接跳过；变了就整个重新解析一遍。重复解析不会产生重复记录，
 * 因为入库时按「来源 + 会话 ID + 序号」去重。
 */
export async function ingestDsh(
  db: Db,
  roots: string[],
  opts: { force?: boolean; table?: PriceTable | null } = {}
): Promise<IngestResult> {
  const result: IngestResult = { files: 0, parsed: 0, inserted: 0, skipped: 0, errors: [] }
  const cursor = db.prepare("SELECT mtime, size FROM file_cursor WHERE path = ?")
  const upsert = db.prepare(
    `INSERT INTO file_cursor (path, mtime, size, rows_read, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(path) DO UPDATE SET mtime=excluded.mtime, size=excluded.size,
       rows_read=excluded.rows_read, updated_at=excluded.updated_at`
  )

  for (const root of roots) {
    let files: string[]
    try {
      files = await discoverSessionFiles(root)
    } catch (e) {
      result.errors.push(root + ": " + (e as Error).message)
      continue
    }

    for (const file of files) {
      result.files++
      try {
        const st = await stat(file)
        const known = cursor.get(file) as { mtime: number; size: number } | undefined
        if (!opts.force && known && known.mtime === Math.floor(st.mtimeMs) && known.size === st.size) {
          continue
        }

        const rows = await parseDshFile(file)
        result.parsed += rows.length
        const { inserted, skipped } = ingestRows(db, rows, opts.table ?? null)
        result.inserted += inserted
        result.skipped += skipped
        upsert.run(file, Math.floor(st.mtimeMs), st.size, rows.length, Date.now())
      } catch (e) {
        result.errors.push(file + ": " + (e as Error).message)
      }
    }
  }

  return result
}