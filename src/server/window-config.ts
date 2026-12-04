import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { DEFAULT_WINDOW_MODE, isWindowMode, type WindowMode } from "@/lib/window"

/**
 * 时间窗口配置。
 *
 * 和 prices.json / budget.json 一样：真实文件 gitignore，只提交 example。
 * 预算页和统计页都读这一份，保证口径只有一个。
 */
export interface WindowConfig {
  mode: WindowMode
  source: string
}

const DEFAULT_PATH = "config/window.json"

function configPath(): string {
  return process.env.TL_WINDOW ?? DEFAULT_PATH
}

export function loadWindowConfig(): WindowConfig {
  const path = configPath()
  if (!existsSync(path)) {
    // 没配就用默认（本地日历月），不报错——开箱即用
    return { mode: DEFAULT_WINDOW_MODE, source: "default" }
  }
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>
    const mode = raw["口径"] ?? raw.mode
    if (!isWindowMode(mode)) {
      console.warn("[window] 配置里的口径不认识: " + String(mode) + "，改用默认值")
      return { mode: DEFAULT_WINDOW_MODE, source: "default(invalid)" }
    }
    return { mode, source: path }
  } catch (e) {
    console.warn("[window] 读取失败: " + (e as Error).message + "，改用默认值")
    return { mode: DEFAULT_WINDOW_MODE, source: "default(error)" }
  }
}

export function saveWindowConfig(mode: WindowMode): { ok: true; path: string } | { ok: false; error: string } {
  const path = configPath()
  try {
    writeFileSync(
      path,
      JSON.stringify(
        {
          口径: mode,
          _说明:
            "统一时间窗口。calendar-month=本地日历月；rolling-7d/30d/90d=滚动天数。" +
            "预算页和统计页都按这个算，改完重启或调 POST /api/settings/window 生效。",
        },
        null,
        2
      ) + "\n",
      "utf8"
    )
    return { ok: true, path }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}
