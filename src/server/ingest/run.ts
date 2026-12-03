import { stat } from "node:fs/promises"
import { parseDshFile, discoverSessionFiles, type DshUsage } from "./dsh"
import type { Db } from "../db/schema"

export interface IngestResult {
  files: number
  parsed: number
  inserted: number
  skipped: number
  errors: string[]
}

/** 本地日（不用 toISOString，那按 UTC 切日） */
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
   project_path, ts_source, ingested_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`

export function ingestRows(db: Db, rows: DshUsage[]): { inserted: number; skipped: number } {
  const stmt = db.prepare(INSERT)
  const now = Date.now()
  let inserted = 0
  let skipped = 0

  db.exec("BEGIN")
  try {
    for (const r of rows) {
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
        now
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
 * 全量扫描。DSH 的 zstd 无法按字节续读，所以按 (mtime,size) 判断变没变；
 * 没变就跳过，变了整篇重解，靠 (source,dedupe_key) 保证幂等。
 */
export async function ingestDsh(db: Db, roots: string[], opts: { force?: boolean } = {}): Promise<IngestResult> {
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
        const { inserted, skipped } = ingestRows(db, rows)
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
