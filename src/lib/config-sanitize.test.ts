import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * 防止模板配置里混进本机私有网关名。
 *
 * 为什么不在这里写死那几个私有名：测试文件本身也进版本库，
 * 写进去等于把私有名又提交了一遍。所以反过来做——只允许公开的厂商/网关名。
 *
 * 加新的公开网关或示例模型时，往下面两个集合里补一条即可。
 */

const ROOT = process.cwd()

/** 公开可查的网关 / 厂商名，写进模板是安全的 */
const PUBLIC_GATEWAYS = new Set([
  "openrouter",
  "siliconflow",
  "your-gateway", // 占位符，提示用户自己填
])

/** 公开模型名，只用来做白名单校验 */
const PUBLIC_MODELS = new Set([
  "deepseek-chat",
  "deepseek-chat-latest",
  "qwen-max",
  "qwen-plus",
  "glm-4-plus",
  "moonshot-v1-8k",
  "gpt-4o",
  "gpt-4o-latest",
  "claude-sonnet-4-5",
])

function readJson(rel: string): any {
  return JSON.parse(readFileSync(join(ROOT, rel), "utf8"))
}

describe("模板配置脱敏", () => {
  it("groups.example.json 的外部接入只用公开网关名", () => {
    const list: unknown[] = readJson("config/groups.example.json").外部接入 ?? []
    expect(Array.isArray(list)).toBe(true)
    for (const name of list) {
      expect(typeof name).toBe("string")
      expect(PUBLIC_GATEWAYS.has(name as string)).toBe(true)
    }
  })

  it("groups.example.json 的官方模型列表为空", () => {
    expect(readJson("config/groups.example.json").官方模型 ?? []).toEqual([])
  })

  it("prices.example.json 的模型名都是公开模型", () => {
    for (const name of Object.keys(readJson("config/prices.example.json").模型 ?? {})) {
      expect(PUBLIC_MODELS.has(name)).toBe(true)
    }
  })

  it("prices.example.json 的别名也没夹带私有名", () => {
    for (const [from, to] of Object.entries(readJson("config/prices.example.json").别名 ?? {})) {
      expect(PUBLIC_MODELS.has(from)).toBe(true)
      expect(PUBLIC_MODELS.has(to as string)).toBe(true)
    }
  })

  it("budget.example.json 的按服务商为空（真实值走本地配置）", () => {
    expect(readJson("config/budget.example.json").按服务商 ?? {}).toEqual({})
  })
})
