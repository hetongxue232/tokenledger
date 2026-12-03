import { homedir } from "node:os"
import { join } from "node:path"
import { existsSync } from "node:fs"

/**
 * 只解析路径，不写死任何人的家目录。
 * DSH_HOME 可覆盖，支持逗号分隔多根（与 ccusage 的约定一致）。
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
