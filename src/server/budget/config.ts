import { readFileSync, existsSync } from "node:fs"
import { join, resolve } from "node:path"

/**
 * 预算配置。放在 config/budget.json，改完重启后端生效。
 */

export interface SubscriptionPlan {
  /** 显示用名称 */
  名称: string
  /** 每月固定费用（美元） */
  月费: number
  /** 这个套餐覆盖哪个服务商的请求；留空表示不覆盖 */
  服务商?: string
}

export interface BudgetConfig {
  /** 预算金额的币种，例如 CNY */
  currency: string
  warnPct: number
  globalLimitCents: number
  byVendor: Map<string, number>
  byProject: Map<string, number>
  subscriptions: SubscriptionPlan[]
  source: string
}

const toCents = (dollars: number): number => Math.round(Number(dollars) * 100)

export function loadBudgetConfig(path?: string): BudgetConfig {
  // 优先读你自己的 budget.json；没有就退回示例文件（示例上限是 50，改之前别当真）
  const candidates = path
    ? [path]
    : process.env.TL_BUDGET
      ? [process.env.TL_BUDGET]
      : [join(process.cwd(), "config", "budget.json"), join(process.cwd(), "config", "budget.example.json")]

  const abs = resolve(candidates.find((p) => existsSync(p)) ?? candidates[0])

  const empty: BudgetConfig = {
    currency: "CNY",
    warnPct: 90,
    globalLimitCents: 0,
    byVendor: new Map(),
    byProject: new Map(),
    subscriptions: [],
    source: abs + " (未找到)",
  }

  if (!existsSync(abs)) return empty

  let json: any
  try {
    json = JSON.parse(readFileSync(abs, "utf8"))
  } catch (e) {
    console.warn("[预算] 配置解析失败，按不设上限处理: " + (e as Error).message)
    return empty
  }

  const byVendor = new Map<string, number>()
  for (const [k, v] of Object.entries(json.按服务商 ?? json.byVendor ?? {})) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) byVendor.set(k, toCents(n))
  }

  const byProject = new Map<string, number>()
  for (const [k, v] of Object.entries(json.按项目 ?? json.byProject ?? {})) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) byProject.set(k, toCents(n))
  }

  const subscriptions: SubscriptionPlan[] = []
  const rawSubs = json.订阅 ?? json.subscriptions ?? []
  if (Array.isArray(rawSubs)) {
    for (const s of rawSubs) {
      if (!s || typeof s !== "object") continue
      const monthly = Number(s.月费 ?? s.monthly)
      if (!Number.isFinite(monthly) || monthly <= 0) continue
      subscriptions.push({
        名称: String(s.名称 ?? s.name ?? "订阅"),
        月费: monthly,
        服务商: typeof s.服务商 === "string" ? s.服务商 : typeof s.vendor === "string" ? s.vendor : undefined,
      })
    }
  }

  const globalRaw = Number(json.总预算?.每月上限 ?? json.global?.monthly)
  const warnRaw = Number(json.预警线百分比 ?? json.warnPct ?? 90)

  return {
    currency: String(json.币种 ?? json.currency ?? "CNY").toUpperCase(),
    warnPct: Number.isFinite(warnRaw) && warnRaw > 0 && warnRaw <= 100 ? warnRaw : 90,
    globalLimitCents: Number.isFinite(globalRaw) && globalRaw > 0 ? toCents(globalRaw) : 0,
    byVendor,
    byProject,
    subscriptions,
    source: abs,
  }
}