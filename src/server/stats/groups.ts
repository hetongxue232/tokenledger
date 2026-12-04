import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"

/**
 * 把模型按「来源」分组。
 *
 * 为什么需要这个：有些人会把第三方模型（聚合网关之类）接进来用，
 * 这些模型的用量和官方直连的混在一起算占比，会让人误判「官方模型花了多少」。
 * 所以分开算，各自结算自己的占比和累计。
 *
 * 匹配规则：provider 名字里「包含」配置里的关键字就算命中，不区分大小写。
 * 写 openrouter 可以同时匹配 openrouter、openrouter-pro、my-openrouter-gateway。
 */

export type GroupId = "official" | "external"

export interface GroupConfig {
  /** 外部接入的 provider 关键字 */
  externalPatterns: string[]
  source: string
}

export interface GroupMeta {
  id: GroupId
  label: string
  /** 命中外部接入的 provider 关键字，用于排查 */
  matchedPattern?: string
}

export const OFFICIAL_LABEL = "官方模型"
export const EXTERNAL_LABEL = "外部接入"

export function loadGroupConfig(path?: string): GroupConfig {
  const candidates = path
    ? [path]
    : process.env.TL_GROUPS
      ? [process.env.TL_GROUPS]
      : [join(process.cwd(), "config", "groups.json"), join(process.cwd(), "config", "groups.example.json")]

  const abs = resolve(candidates.find((p) => existsSync(p)) ?? candidates[0])
  const empty: GroupConfig = { externalPatterns: [], source: abs + " (未找到)" }

  if (!existsSync(abs)) return empty

  try {
    const json = JSON.parse(readFileSync(abs, "utf8"))
    const raw = json.外部接入 ?? json.external ?? []
    const patterns = Array.isArray(raw)
      ? raw.filter((x: unknown) => typeof x === "string" && x.trim()).map((x: string) => x.trim().toLowerCase())
      : []
    return { externalPatterns: patterns, source: abs }
  } catch (e) {
    console.warn("[分组] 配置解析失败，全部按官方模型处理: " + (e as Error).message)
    return empty
  }
}

/** 判断一个 provider 属于哪一组 */
export function classifyProvider(provider: string | null, cfg: GroupConfig): GroupMeta {
  const p = (provider ?? "").toLowerCase()
  for (const pattern of cfg.externalPatterns) {
    if (p.includes(pattern)) {
      return { id: "external", label: EXTERNAL_LABEL, matchedPattern: pattern }
    }
  }
  return { id: "official", label: OFFICIAL_LABEL }
}

/**
 * 一组模型行可能有多个 provider（GROUP_CONCAT 出来的）。
 * 只要其中任意一个命中外部规则，整行算外部——因为这一行的钱有外部成分，
 * 混进官方组会把官方的数字抬高。
 */
export function classifyProviders(providers: string | null, cfg: GroupConfig): GroupMeta {
  const list = (providers ?? "").split(",").map((x) => x.trim()).filter(Boolean)
  if (list.length === 0) return { id: "official", label: OFFICIAL_LABEL }

  for (const p of list) {
    const meta = classifyProvider(p, cfg)
    if (meta.id === "external") return meta
  }
  return { id: "official", label: OFFICIAL_LABEL }
}