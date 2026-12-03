import { homedir } from "node:os"
import { join } from "node:path"
import { existsSync } from "node:fs"

/**
 * 找出要扫描的日志目录。
 *
 * 默认用当前用户家目录下的 .dsh；也可以用 DSH_HOME 环境变量指定，
 * 多个目录用逗号分隔。代码里不写死任何人的路径。
 */
export function resolveDshRoots(): string[] {
  const raw = process.env.DSH_HOME
  if (raw && raw.trim()) {
    return raw.split(",").map((s) => s.trim()).filter(Boolean)
  }
  const fallback = join(homedir(), ".dsh")
  return existsSync(fallback) ? [fallback] : []
}

export const config = {
  port: Number(process.env.PORT ?? 8787),
  host: process.env.HOST ?? "127.0.0.1",
  dbPath: process.env.TL_DB ?? join(process.cwd(), "data", "tokenledger.db"),
  dshRoots: resolveDshRoots(),
}