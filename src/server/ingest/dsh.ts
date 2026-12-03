import { readdir, stat } from "node:fs/promises"
import { join } from "node:path"
import { readMaybeZstd } from "./zstd"

export interface DshUsage {
  dedupeKey: string
  sessionId: string
  seq: number | null
  ts: number
  provider: string | null
  model: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
  projectPath: string | null
  timestampSource: "event" | "session"
}

interface Header {
  sessionId: string
  createdAt: number | null
  cwd: string | null
}

/** 从文件名判断这是第几代日志。session.v4.jsonl 是第 4 代，session.jsonl 算第 0 代。 */
function generationOf(name: string): number | null {
  const base = name.endsWith(".zstd") ? name.slice(0, -5) : name
  if (!base.startsWith("session") || !base.endsWith(".jsonl")) return null
  const stem = base.slice("session".length, -".jsonl".length)
  if (stem === "") return 0
  if (!stem.startsWith(".v")) return null
  const digits = stem.slice(2)
  return /^[0-9]+$/.test(digits) ? Number(digits) : null
}

/** 一个会话目录里可能躺着好几代日志，只认最新的那一份，否则同一批数据会被算两遍。 */
async function newestSessionFile(dir: string): Promise<string | null> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return null
  }
  let best: { gen: number; file: string } | null = null
  for (const n of names) {
    const gen = generationOf(n)
    if (gen === null) continue
    if (!best || gen > best.gen) best = { gen, file: join(dir, n) }
  }
  return best?.file ?? null
}

interface Route {
  provider: string | null
  model: string | null
}

function parseUsage(u: any) {
  if (!u || typeof u !== "object") return null
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)

  const input = num(u.inputTokens)
  const cacheR = num(u.cacheReadTokens)
  const cacheW = num(u.cacheWriteTokens)
  const total = num(u.totalTokens)
  const output =
    typeof u.outputTokens === "number" && Number.isFinite(u.outputTokens)
      ? u.outputTokens
      : typeof u.inputTokens === "number"
        ? Math.max(0, total - input - cacheR - cacheW)
        : 0

  if (input + output + cacheR + cacheW === 0) return null
  return { input, output, cacheR, cacheW, total }
}

export async function parseDshFile(file: string): Promise<DshUsage[]> {
  const text = await readMaybeZstd(file)
  if (!text) return []

  const lines = text.split("\n")
  let header: Header | null = null
  let route: Route = { provider: null, model: null }
  let out: DshUsage[] = []

  for (const line of lines) {
    if (!line.trim()) continue
    let ev: any
    try {
      ev = JSON.parse(line)
    } catch {
      continue
    }

    if (!header) {
      if (ev.type !== "session") continue
      header = {
        sessionId: String(ev.id ?? "unknown"),
        createdAt: typeof ev.createdAt === "number" ? ev.createdAt : null,
        cwd: typeof ev.cwd === "string" ? ev.cwd : null,
      }
      continue
    }

    const data = ev.data
    if (!data) continue

    switch (ev.type) {
      case "request/header": {
        const cfg = data.header?.config
        if (cfg) {
          route = {
            provider: typeof cfg.provider === "string" ? cfg.provider : route.provider,
            model: typeof cfg.model === "string" ? cfg.model : route.model,
          }
        }
        continue
      }
      case "request/context": {
        route = {
          provider: typeof data.provider === "string" ? data.provider : route.provider,
          model: typeof data.model === "string" ? data.model : route.model,
        }
        continue
      }
      case "session/end-seed": {
        if (data.inherited === true) out = []
        continue
      }
      case "assistant/message":
      case "assistant/attempt":
      case "compaction/summary": {
        const usage = parseUsage(data.usage)
        if (!usage) continue

        const seq = typeof ev.seq === "number" ? ev.seq : null
        const eventTime = typeof ev.time === "number" && ev.time > 0 ? ev.time : null
        const ts = eventTime ?? header.createdAt
        if (ts === null) continue

        const provider =
          ev.type === "compaction/summary" && typeof data.provider === "string"
            ? data.provider
            : route.provider
        const model =
          (ev.type === "compaction/summary" && typeof data.model === "string"
            ? data.model
            : route.model) ?? "unknown"

        out.push({
          dedupeKey:
            seq !== null
              ? header.sessionId + ":" + seq
              : header.sessionId + ":" + ts + ":" + model + ":" + usage.input + ":" + usage.output,
          sessionId: header.sessionId,
          seq,
          ts,
          provider,
          model,
          inputTokens: usage.input,
          outputTokens: usage.output,
          cacheReadTokens: usage.cacheR,
          cacheWriteTokens: usage.cacheW,
          totalTokens: usage.total,
          projectPath: header.cwd,
          timestampSource: eventTime ? "event" : "session",
        })
        continue
      }
      default:
        continue
    }
  }

  return out
}

export async function discoverSessionFiles(root: string): Promise<string[]> {
  const sessionsDir = join(root, "sessions")
  let projects: string[]
  try {
    projects = await readdir(sessionsDir)
  } catch {
    return []
  }

  const files: string[] = []
  for (const p of projects) {
    if (p.startsWith(".")) continue
    const projDir = join(sessionsDir, p)
    let st
    try {
      st = await stat(projDir)
    } catch {
      continue
    }
    if (!st.isDirectory()) continue

    let sessions: string[]
    try {
      sessions = await readdir(projDir)
    } catch {
      continue
    }
    for (const s of sessions) {
      if (s.startsWith(".")) continue
      const f = await newestSessionFile(join(projDir, s))
      if (f) files.push(f)
    }
  }
  return files
}