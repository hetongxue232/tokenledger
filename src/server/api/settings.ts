import { Hono } from "hono"
import { WINDOW_MODES, computeWindow, isWindowMode, windowModeLabel } from "@/lib/window"
import { loadWindowConfig, saveWindowConfig } from "../window-config"

/**
 * 全局设置。
 *
 * 目前只有「时间窗口口径」一项，但它很关键：预算页和统计页必须读同一份，
 * 否则两个页面的数字永远对不上。
 */
export function settingsRoutes() {
  const r = new Hono()

  const payload = () => {
    const cfg = loadWindowConfig()
    const range = computeWindow(cfg.mode)
    return {
      window: {
        mode: cfg.mode,
        label: windowModeLabel(cfg.mode),
        source: cfg.source,
        from: range.from,
        to: range.to,
        dayCount: range.dayCount,
        periodDays: range.periodDays,
        elapsedDays: range.elapsedDays,
        remainingDays: range.remainingDays,
      },
      options: WINDOW_MODES,
    }
  }

  r.get("/window", (c) => c.json(payload()))

  /** 切换口径。切完立刻返回新窗口，前端不用再猜。 */
  r.post("/window", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { mode?: unknown } | null
    const mode = body?.mode
    if (!isWindowMode(mode)) {
      return c.json(
        {
          error: "invalid_mode",
          message: "口径只能是 " + WINDOW_MODES.map((m) => m.value).join(" / "),
        },
        400
      )
    }
    const saved = saveWindowConfig(mode)
    if (!saved.ok) {
      return c.json({ error: "write_failed", message: saved.error }, 500)
    }
    return c.json({ ok: true, ...payload() })
  })

  return r
}
