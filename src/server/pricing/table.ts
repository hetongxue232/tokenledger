import { createHash } from "node:crypto"
import { periodOf } from "./periods"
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
  /** 价格表里有没有显式写缓存读价。没写就是没写，不要假装是 0。 */
  hasCacheRead: boolean
  /** 价格表里有没有显式写缓存写价 */
  hasCacheWrite: boolean
}

/**
 * 分时定价：同一个模型按时间段不同价。
 * 目前只有 DeepSeek 用得上（工作日 9-12 / 14-18 高峰，其余半价）。
 */
export interface PeriodPricing {
  /** 引用哪个时段规则，对应 periods.ts 里的 PERIOD_RULES */
  ruleId: string
  peak: ModelPrice
  offpeak: ModelPrice
}

export interface PriceTable {
  models: Map<string, ModelPrice>
  /** 分时定价的模型。不在这个表里的按单一价算。 */
  periodModels: Map<string, PeriodPricing>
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
  /** 文件内容哈希，可追溯当时用的是哪版价格 */
  version: string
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
  /** 分时定价：{ 峰: {...}, 谷: {...} } */
  峰谷?: { 峰?: RawModel; 谷?: RawModel; peak?: RawModel; offpeak?: RawModel }
  /** 引用哪个时段规则 */
  时段?: string
  period?: string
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
  const cacheReadRaw = raw.缓存读 ?? raw.cacheRead
  const cacheWriteRaw = raw.缓存写 ?? raw.cacheWrite
  return {
    input: num(raw.输入 ?? raw.input) * mul,
    output: num(raw.输出 ?? raw.output) * mul,
    cacheRead: num(cacheReadRaw) * mul,
    cacheWrite: num(cacheWriteRaw) * mul,
    // 只有 undefined / null 才算「没写」。写 0 是明确的「缓存免费」。
    hasCacheRead: cacheReadRaw !== undefined && cacheReadRaw !== null,
    hasCacheWrite: cacheWriteRaw !== undefined && cacheWriteRaw !== null,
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
    periodModels: new Map(),
    aliases: new Map(),
    fallback: null,
    currency: "CNY",
    rates: new Map(Object.entries(DEFAULT_RATES)),
    loadedAt: new Date().toISOString(),
    source: abs + " (未找到)",
    warnings,
    version: "none",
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
  const periodModels = new Map<string, PeriodPricing>()

  for (const [name, raw] of Object.entries(json.模型 ?? json.models ?? {})) {
    if (!raw || typeof raw !== "object") continue
    const entry = raw as RawModel

    // 分时定价的模型：解析峰谷两档
    const split = entry.峰谷 ?? null
    if (split) {
      const ruleId = String(entry.时段 ?? entry.period ?? "")
      if (!ruleId) {
        warnings.push("模型 " + name + " 配了峰谷价但没写时段规则，已跳过")
        continue
      }
      const peakRaw = split.峰 ?? split.peak
      const offRaw = split.谷 ?? split.offpeak
      if (!peakRaw || !offRaw) {
        warnings.push("模型 " + name + " 的峰谷价缺了峰或谷，已跳过")
        continue
      }
      const curr = entry.币种 ?? entry.currency ?? defaultCurrency
      const peak = toPrice({ ...peakRaw, currency: curr }, rateOf, warnings, name + "(峰)")
      const offpeak = toPrice({ ...offRaw, currency: curr }, rateOf, warnings, name + "(谷)")
      if (!peak || !offpeak) continue
      periodModels.set(name, { ruleId, peak, offpeak })
      // 单一价表里放峰价，保证不知道时段时也有个值可退
      models.set(name, peak)
      continue
    }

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
    periodModels,
    aliases,
    fallback,
    currency,
    rates,
    loadedAt: new Date().toISOString(),
    source: abs,
    warnings,
    // 版本号 = 文件内容哈希，用来回答「这条记录是按哪版价算的」
    version: versionOf(abs),
  }
}

/** 价格表版本号：文件内容算短哈希。文件不改，版本就不变。 */
function versionOf(path: string): string {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 12)
  } catch {
    return "unknown"
  }
}

/** 价格可信度，从高到低：exact > alias > normalized > median > fallback > none */
export type MatchKind = "exact" | "alias" | "normalized" | "manual" | "median" | "fallback" | "none"

export interface PriceMatch {
  price: ModelPrice | null
  kind: MatchKind
  /** 命中的是哪个键，方便排查 */
  matchedKey?: string
  /** 分时定价时，这一笔落在哪个时段。单一价模型为 undefined */
  period?: "peak" | "offpeak"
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
export function lookupPrice(
  table: PriceTable,
  model: string,
  providerHint: string | null = null,
  peers: string[] | null = null,
  manual: Map<string, ModelPrice> | null = null,
  ts: number | null = null
): PriceMatch {
  // 分时定价的模型：精确命中后还要按记录时间选峰/谷那一档
  const period = table.periodModels.get(model)
  if (period) {
    const which = periodOf(period.ruleId, ts)
    return {
      price: which === "peak" ? period.peak : period.offpeak,
      kind: "exact",
      matchedKey: model,
      period: which,
    }
  }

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

  // 手工价排在官方之后、估算之前：官方有价用官方（权威），没有才用你录的。
  const m = manual?.get(model)
  if (m) return { price: m, kind: "manual", matchedKey: model }

  // 同服务商取中位价。样本少于 3 个不硬凑，宁可留空。
  const median = medianPriceOf(table, providerHint, peers)
  if (median) return { price: median, kind: "median" }

  if (table.fallback) return { price: table.fallback, kind: "fallback" }

  return { price: null, kind: "none" }
}

/**
 * 取中位价。
 *
 * 用中位数而不是平均数：价格池里有很贵的旗舰模型，平均数会被拽飞。
 * 去头去尾各 10% 再取中位，压掉极端值。
 */
function medianPriceOf(
  table: PriceTable,
  provider: string | null,
  peers: string[] | null
): ModelPrice | null {
  // 没有 provider 就不知道跟谁类比，直接放弃。
  // 也不拿全表算——那等于把不同服务商的价格混在一起，估出来的数没有依据。
  if (!provider || !peers || peers.length === 0) return null

  // 只用「同一个 provider 服务过、且价格表里查得到」的模型做样本。
  const pool: ModelPrice[] = []
  for (const name of peers) {
    const p = table.models.get(name)
    if (p && p.input > 0) pool.push(p)
  }
  if (pool.length < 3) return null

  const pick = (get: (p: ModelPrice) => number) => {
    const vals = pool.map(get).filter((v) => Number.isFinite(v)).sort((x, y) => x - y)
    if (vals.length === 0) return 0
    const cut = Math.floor(vals.length * 0.1)
    const trimmed = vals.slice(cut, vals.length - cut)
    const arr = trimmed.length > 0 ? trimmed : vals
    return arr[Math.floor(arr.length / 2)]
  }

  return {
    input: pick((p) => p.input),
    output: pick((p) => p.output),
    cacheRead: pick((p) => p.cacheRead),
    cacheWrite: pick((p) => p.cacheWrite),
    hasCacheRead: false,
    hasCacheWrite: false,
  }
}