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
  return db
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS requests (
  id            INTEGER PRIMARY KEY,
  source        TEXT NOT NULL,
  dedupe_key    TEXT NOT NULL,
  session_id    TEXT,
  seq           INTEGER,
  ts            INTEGER NOT NULL,          -- epoch ms
  day           TEXT NOT NULL,             -- YYYY-MM-DD 本地日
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
CREATE INDEX IF NOT EXISTS idx_requests_day  ON requests(day);
CREATE INDEX IF NOT EXISTS idx_requests_model ON requests(model, day);

CREATE TABLE IF NOT EXISTS file_cursor (
  path       TEXT PRIMARY KEY,
  mtime      INTEGER NOT NULL,
  size       INTEGER NOT NULL,
  rows_read  INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
`
