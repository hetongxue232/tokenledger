import { readFileSync, existsSync } from "node:fs"
import { join, resolve } from "node:path"

/**
 * 价格表。放在 config/prices.json，改完重启后端就生效。
 *
 * 单位是「每百万 token 多少美元」——这是各家官网的通用写法，
 * 填的时候直接抄官网数字即可，不用换算。
 */

export interface ModelPrice {
  /** 每百万输入 token 的美元价 */
  input: number
  /** 每百万输出 token 的美元价 */
  output: number
  /** 每百万缓存读取 token 的美元价 */
  cacheRead: number
  /** 每百万缓存写入 token 的美元价 */
  cacheWrite: number
}

export interface PriceTable {
  models: Map<string, ModelPrice>
  aliases: Map<string, string>
  /** 查不到模型时用的兜底价；null 表示宁可留空也不瞎猜 */
  fallback: ModelPrice | null
  currency: string
  loadedAt: string
  source: string
}

interface RawModel {
  输入?: number
  输出?: number
  缓存读?: number
  缓存写?: number
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function toPrice(raw: RawModel): ModelPrice {
  return {
    input: num(raw.输入 ?? raw.input),
    output: num(raw.输出 ?? raw.output),
    cacheRead: num(raw.缓存读 ?? raw.cacheRead),
    cacheWrite: num(raw.缓存写 ?? raw.cacheWrite),
  }
}

/** 读价格表。文件不存在或格式坏了就返回空表，让所有金额留空而不是瞎算。 */
export function loadPriceTable(path?: string): PriceTable {
  // 优先读你自己的 prices.json；没有就退回仓库里的示例文件
  const candidates = path
    ? [path]
    : process.env.TL_PRICES
      ? [process.env.TL_PRICES]
      : [join(process.cwd(), "config", "prices.json"), join(process.cwd(), "config", "prices.example.json")]

  const abs = resolve(candidates.find((p) => existsSync(p)) ?? candidates[0])

  const empty: PriceTable = {
    models: new Map(),
    aliases: new Map(),
    fallback: null,
    currency: "USD",
    loadedAt: new Date().toISOString(),
    source: abs + " (未找到)",
  }

  if (!existsSync(abs)) return empty

  let json: any
  try {
    json = JSON.parse(readFileSync(abs, "utf8"))
  } catch (e) {
    console.warn("[价格表] 解析失败，金额将全部留空: " + (e as Error).message)
    return empty
  }

  const models = new Map<string, ModelPrice>()
  for (const [name, raw] of Object.entries(json.模型 ?? json.models ?? {})) {
    if (raw && typeof raw === "object") models.set(name, toPrice(raw as RawModel))
  }

  const aliases = new Map<string, string>()
  for (const [from, to] of Object.entries(json.别名 ?? json.aliases ?? {})) {
    if (typeof to === "string") aliases.set(from, to)
  }

  const fallbackRaw = json.兜底价 ?? json.fallback
  const fallback = fallbackRaw && typeof fallbackRaw === "object" ? toPrice(fallbackRaw) : null

  return {
    models,
    aliases,
    fallback,
    currency: String(json.货币 ?? json.currency ?? "USD"),
    loadedAt: new Date().toISOString(),
    source: abs,
  }
}

export type MatchKind = "exact" | "alias" | "normalized" | "fallback" | "none"

export interface PriceMatch {
  price: ModelPrice | null
  kind: MatchKind
  /** 命中的是哪个键，方便排查 */
  matchedKey?: string
}

/** 去掉末尾的日期、版本号、-latest 之类，用来做模糊匹配 */
function normalize(name: string): string {
  return name
    .replace(/-(\d{4}-\d{2}-\d{2})$/, "")
    .replace(/-v\d+(\.\d+)*$/, "")
    .replace(/-latest$/, "")
    .replace(/-(\d{8})$/, "")
}

/**
 * 查一个模型的价格。顺序：精确 → 别名 → 去掉后缀再精确 → 兜底价 → 查不到。
 *
 * 查不到时返回 null，调用方必须把金额留空，不能填 0。
 */
export function lookupPrice(table: PriceTable, model: string): PriceMatch {
  const exact = table.models.get(model)
  if (exact) return { price: exact, kind: "exact", matchedKey: model }

  const alias = table.aliases.get(model)
  if (alias) {
    const p = table.models.get(alias)
    if (p) return { price: p, kind: "alias", matchedKey: alias }
  }

  const norm = normalize(model)
  if (norm !== model) {
    const p = table.models.get(norm) ?? (table.aliases.has(norm) ? table.models.get(table.aliases.get(norm)!) : undefined)
    if (p) return { price: p, kind: "normalized", matchedKey: norm }
  }

  if (table.fallback) return { price: table.fallback, kind: "fallback" }

  return { price: null, kind: "none" }
}