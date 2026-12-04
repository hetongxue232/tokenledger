import type { Db } from "../db/schema"
import type { ModelPrice } from "./table"

/**
 * 手工录价。
 *
 * ── 为什么存数据库而不是 config/prices.json ──
 *
 * 1. prices.json 是「官方价 / 人手抄的价」，是人工维护的静态文件。
 *    界面上点一下就改写它，等于把它变成程序生成的文件——注释、字段顺序、
 *    手写的说明全被冲掉，人再想改就得面对一坨机器排版。
 * 2. 写文件不是原子的。两次点击并发、或者写到一半崩溃，文件就坏了，没有事务回滚。
 * 3. 文件改完要重启或调 reload，而录价是交互动作，点完就该立刻看到结果。
 * 4. 更关键的：官方价和手工价优先级不同。官方价出现时要盖掉手工价，
 *    混在同一张模型表里就分不出哪个是哪个了。
 *
 * 所以：数据库存手工价，配置文件存官方价，查价时官方优先。
 *
 * ── 优先级 ──
 *
 * 官方价（prices.json 查得到）> 手工价 > 中位价估算 > 兜底价 > 无
 *
 * 官方有价时即使录了手工价也用官方——官方是权威的，
 * 录手工价通常是因为当时没有官方价。
 */

export interface ManualPriceRow {
  model: string
  input: number
  output: number
  cache_read: number
  cache_write: number
  note: string | null
  created_at: number
  updated_at: number
}

/** 读全部手工价，转成计价层能用的 ModelPrice */
export function loadManualPrices(db: Db): Map<string, ModelPrice> {
  const out = new Map<string, ModelPrice>()
  const rows = db
    .prepare("SELECT model, input, output, cache_read, cache_write FROM manual_prices")
    .all() as unknown as ManualPriceRow[]

  for (const r of rows) {
    out.set(r.model, {
      input: r.input,
      output: r.output,
      cacheRead: r.cache_read,
      cacheWrite: r.cache_write,
      // 手工价前端强制填四个字段，所以都算显式
      hasCacheRead: true,
      hasCacheWrite: true,
    })
  }
  return out
}

export function listManualPrices(db: Db): ManualPriceRow[] {
  return db
    .prepare("SELECT * FROM manual_prices ORDER BY updated_at DESC")
    .all() as unknown as ManualPriceRow[]
}

export interface ManualPriceInput {
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  note?: string
}

export function validateManualPrice(
  input: unknown
): { ok: true; value: ManualPriceInput } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "缺少请求体" }
  const o = input as Record<string, unknown>

  const model = typeof o.model === "string" ? o.model.trim() : ""
  if (!model) return { ok: false, error: "model 不能为空" }

  const num = (key: string): number | null => {
    const v = o[key]
    if (v === undefined || v === null || v === "") return null
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 ? n : null
  }

  const inputPrice = num("input")
  const outputPrice = num("output")
  if (inputPrice === null) return { ok: false, error: "input 必须是不小于 0 的数字" }
  if (outputPrice === null) return { ok: false, error: "output 必须是不小于 0 的数字" }

  const cacheRead = num("cacheRead") ?? 0
  const cacheWrite = num("cacheWrite") ?? 0

  return {
    ok: true,
    value: {
      model,
      input: inputPrice,
      output: outputPrice,
      cacheRead,
      cacheWrite,
      note: typeof o.note === "string" ? o.note.slice(0, 200) : undefined,
    },
  }
}

export function upsertManualPrice(db: Db, p: ManualPriceInput): ManualPriceRow {
  const now = Date.now()
  db.prepare(
    `INSERT INTO manual_prices (model, input, output, cache_read, cache_write, note, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(model) DO UPDATE SET
       input=excluded.input, output=excluded.output,
       cache_read=excluded.cache_read, cache_write=excluded.cache_write,
       note=excluded.note, updated_at=excluded.updated_at`
  ).run(p.model, p.input, p.output, p.cacheRead, p.cacheWrite, p.note ?? null, now, now)

  return db.prepare("SELECT * FROM manual_prices WHERE model = ?").get(p.model) as unknown as ManualPriceRow
}

export function deleteManualPrice(db: Db, model: string): boolean {
  const res = db.prepare("DELETE FROM manual_prices WHERE model = ?").run(model)
  return Number(res.changes) > 0
}
