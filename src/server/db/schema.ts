import { DatabaseSync } from "node:sqlite"
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"

export type Db = DatabaseSync

export function openDb(path: string): Db {
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec("PRAGMA journal_mode = WAL")
  db.exec("PRAGMA synchronous = NORMAL")
  db.exec(SCHEMA)
  migrate(db)
  return db
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS requests (
  id            INTEGER PRIMARY KEY,
  source        TEXT NOT NULL,
  dedupe_key    TEXT NOT NULL,
  session_id    TEXT,
  seq           INTEGER,
  ts            INTEGER NOT NULL,          -- epoch millis
  day           TEXT NOT NULL,             -- 本地日期 YYYY-MM-DD
  provider      TEXT,
  model         TEXT NOT NULL,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read    INTEGER NOT NULL DEFAULT 0,
  cache_write   INTEGER NOT NULL DEFAULT 0,
  total_tokens  INTEGER NOT NULL DEFAULT 0,
  project_path  TEXT,
  ts_source     TEXT,
  ingested_at   INTEGER NOT NULL,
  UNIQUE(source, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_requests_day   ON requests(day);
CREATE INDEX IF NOT EXISTS idx_requests_model ON requests(model, day);

CREATE TABLE IF NOT EXISTS file_cursor (
  path       TEXT PRIMARY KEY,
  mtime      INTEGER NOT NULL,
  size       INTEGER NOT NULL,
  rows_read  INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
`

/**
 * 成本相关的列是后来才加的，用 ALTER 补上。
 *
 * 为什么不重新建表：用户库里已经有上万行数据，删表重建等于把账本清零。
 * 这里逐列检查，缺哪个补哪个，补完再回填。
 */
function migrate(db: Db): void {
  const cols = new Set(
    (db.prepare("PRAGMA table_info(requests)").all() as Array<{ name: string }>).map((c) => c.name)
  )

  const additions: Array<[string, string]> = [
    // 钱：入库时算一次，之后永不改。null 表示这个模型没定价。
    ["cost_cents", "INTEGER"],
    // 计价依据：算的时候用的是哪一档价（精确 / 别名 / 模糊 / 中位 / 兜底 / 无）
    ["cost_source", "TEXT"],
    // 价格表版本，方便回答「当时是按哪版价算的」
    ["price_version", "TEXT"],
    // 缓存价是不是拿输入价顶替的
    ["cost_flags", "TEXT"],
  ]

  for (const [name, type] of additions) {
    if (!cols.has(name)) {
      db.exec(`ALTER TABLE requests ADD COLUMN ${name} ${type}`)
    }
  }

  db.exec("CREATE INDEX IF NOT EXISTS idx_requests_cost_source ON requests(cost_source)")

  // 手工录价。为什么放数据库不放 config/prices.json，见 pricing/manual.ts 顶部注释。
  db.exec(`
    CREATE TABLE IF NOT EXISTS manual_prices (
      model        TEXT PRIMARY KEY,
      input        REAL NOT NULL,
      output       REAL NOT NULL,
      cache_read   REAL NOT NULL DEFAULT 0,
      cache_write  REAL NOT NULL DEFAULT 0,
      note         TEXT,
      created_at   INTEGER NOT NULL,
      updated_at   INTEGER NOT NULL
    )
  `)

  // 审计日志：什么时候改了什么价、影响了多少行。
  // 只增不改，用来回答「这笔钱当时是按哪个价算的」。
  db.exec(`
    CREATE TABLE IF NOT EXISTS price_audit (
      id            INTEGER PRIMARY KEY,
      at            INTEGER NOT NULL,
      action        TEXT NOT NULL,
      model         TEXT,
      detail        TEXT,
      rows_affected INTEGER NOT NULL DEFAULT 0
    )
  `)
  db.exec("CREATE INDEX IF NOT EXISTS idx_price_audit_at ON price_audit(at DESC)")
  db.exec("CREATE INDEX IF NOT EXISTS idx_price_audit_model ON price_audit(model)")
}