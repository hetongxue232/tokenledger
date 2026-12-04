import { readFileSync, existsSync } from "node:fs"
import { join, resolve } from "node:path"

/**
 * 价格表。放在 config/prices.json，改完重启后端就生效，不用碰代码。
 *
 * 支持多币种：
 * - 顶层「计价币种」决定最终显示和入库用哪种钱
 * - 顶层「汇率」写「1 单位某币种 = 多少计价币种」，改汇率只改这里
 * - 每个模型可以单独写「币种」，不写就用「默认币种」
 *
 * 单位一律是「每百万 token 多少钱」，直接抄各家官网的数字。
 */

export interface ModelPrice {
  /** 每百万输入 token 的价格（已换算成计价币种） */
  input: number
  /** 每百万输出 token 的价格 */
  output: number
  /** 每百万缓存读取 token 的价格 */
  cacheRead: number
  /** 每百万缓存写入 token 的价格 */
  cacheWrite: number
}

export interface PriceTable {
  models: Map<string, ModelPrice>
  aliases: Map<string, string>
  /** 查不到模型时用的兜底价；null 表示宁可留空也不瞎猜 */
  fallback: ModelPrice | null
  /** 最终显示用的币种，例如 CNY */
  currency: string
  /** 1 单位某币种 = 多少计价币种。CNY 恒为 1。 */
  rates: Map<string, number>
  loadedAt: string
  source: string
  /** 加载过程中的提示，比如某个模型的币种没配汇率 */
  warnings: string[]
}

interface RawModel {
  输入?: number
  输出?: number
  缓存读?: number
  缓存写?: number
  币种?: string
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  currency?: string
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

const DEFAULT_RATES: Record<string, number> = { CNY: 1, USD: 7.2 }

function toPrice(raw: RawModel, rateOf: (currency: string) => number | null, warnings: string[], modelName: string): ModelPrice | null {
  const rawCurrency = String(raw.币种 ?? raw.currency ?? "").toUpperCase() || null
  const rate = rawCurrency ? rateOf(rawCurrency) : 1
  if (rate === null) {
    warnings.push("模型 " + modelName + " 的币种 " + rawCurrency + " 没有配置汇率，已跳过")
    return null
  }
  const mul = rate
  return {
    input: num(raw.输入 ?? raw.input) * mul,
    output: num(raw.输出 ?? raw.output) * mul,
    cacheRead: num(raw.缓存读 ?? raw.cacheRead) * mul,
    cacheWrite: num(raw.缓存写 ?? raw.cacheWrite) * mul,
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
  const warnings: string[] = []

  const empty: PriceTable = {
    models: new Map(),
    aliases: new Map(),
    fallback: null,
    currency: "CNY",
    rates: new Map(Object.entries(DEFAULT_RATES)),
    loadedAt: new Date().toISOString(),
    source: abs + " (未找到)",
    warnings,
  }

  if (!existsSync(abs)) return empty

  let json: any
  try {
    json = JSON.parse(readFileSync(abs, "utf8"))
  } catch (e) {
    console.warn("[价格表] 解析失败，金额将全部留空: " + (e as Error).message)
    warnings.push("JSON 解析失败: " + (e as Error).message)
    return empty
  }

  const currency = String(json.计价币种 ?? json.currency ?? "CNY").toUpperCase()

  // 汇率：1 单位某币种 = 多少计价币种。计价币种自己恒为 1。
  const rates = new Map<string, number>(Object.entries(DEFAULT_RATES))
  for (const [code, v] of Object.entries(json.汇率 ?? json.rates ?? {})) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) rates.set(code.toUpperCase(), n)
  }
  rates.set(currency, 1)

  const rateOf = (c: string): number | null => {
    if (c === currency) return 1
    const r = rates.get(c)
    return r !== undefined && Number.isFinite(r) && r > 0 ? r : null
  }

  const defaultCurrency = String(json.默认币种 ?? json.defaultCurrency ?? "CNY").toUpperCase()

  const models = new Map<string, ModelPrice>()
  for (const [name, raw] of Object.entries(json.模型 ?? json.models ?? {})) {
    if (!raw || typeof raw !== "object") continue
    const entry = raw as RawModel
    // 没写币种的模型，按默认币种处理
    const p = toPrice({ ...entry, currency: entry.币种 ?? entry.currency ?? defaultCurrency }, rateOf, warnings, name)
    if (p) models.set(name, p)
  }

  const aliases = new Map<string, string>()
  for (const [from, to] of Object.entries(json.别名 ?? json.aliases ?? {})) {
    if (typeof to === "string") aliases.set(from, to)
  }

  const fallbackRaw = json.兜底价 ?? json.fallback
  const fallback =
    fallbackRaw && typeof fallbackRaw === "object"
      ? toPrice({ ...(fallbackRaw as RawModel), currency: (fallbackRaw as RawModel).币种 ?? (fallbackRaw as RawModel).currency ?? defaultCurrency }, rateOf, warnings, "兜底价")
      : null

  if (warnings.length) for (const w of warnings) console.warn("[价格表] " + w)

  return {
    models,
    aliases,
    fallback,
    currency,
    rates,
    loadedAt: new Date().toISOString(),
    source: abs,
    warnings,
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
