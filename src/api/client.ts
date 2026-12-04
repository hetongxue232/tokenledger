import type {
  ReconResponse,
  BudgetResponse,
  StatsDailyResponse,
  StatsModelResponse,
  StatsUnpricedResponse,
  StatsProviderResponse,
  StatsDetailResponse,
  WindowSettingsResponse,
  WindowMode,
} from "@/types"

// 页面拿数据的唯一入口。全部走 HTTP，不直接读数据库——
// 这样以后换成别的存储、或者套个桌面外壳，页面都不用改。
const BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8787"

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: { accept: "application/json" } })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json() as Promise<T>
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body === undefined
      ? { accept: "application/json" }
      : { accept: "application/json", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  const json = text ? JSON.parse(text) : null
  if (!res.ok) throw new Error(json?.message ?? `${res.status} ${res.statusText}`)
  return json as T
}

export const api = {
  recon: (from: string, to: string, vendor = "all") =>
    get<ReconResponse>(`/api/recon?from=${from}&to=${to}&vendor=${vendor}`),
  budget: () => get<BudgetResponse>("/api/budget"),
  statsDaily: (from: string, to: string) =>
    get<StatsDailyResponse>(`/api/stats/daily?from=${from}&to=${to}`),
  /** 按模型聚合。传 model/provider 会在服务端过滤，totals 跟着重算。 */
  statsByModel: (from: string, to: string, filter: { model?: string; provider?: string } = {}) => {
    const q = new URLSearchParams({ from, to })
    if (filter.model) q.set("model", filter.model)
    if (filter.provider) q.set("provider", filter.provider)
    return get<StatsModelResponse>(`/api/stats/by-model?${q}`)
  },

  /** 按服务商聚合，同样支持筛选 */
  statsByProvider: (from: string, to: string, filter: { model?: string; provider?: string } = {}) => {
    const q = new URLSearchParams({ from, to })
    if (filter.model) q.set("model", filter.model)
    if (filter.provider) q.set("provider", filter.provider)
    return get<StatsProviderResponse>(`/api/stats/by-provider?${q}`)
  },

  /** 下钻到某个服务商：providerExact 精确匹配，保证明细合计等于表头金额 */
  statsByProviderExact: (from: string, to: string, provider: string) => {
    const q = new URLSearchParams({ from, to, providerExact: provider })
    return get<StatsModelResponse>(`/api/stats/by-model?${q}`)
  },

  /** 下钻：某个模型按服务商拆开的明细 */
  statsModelDetail: (from: string, to: string, model: string) => {
    const q = new URLSearchParams({ from, to, model })
    return get<StatsDetailResponse>(`/api/stats/model-detail?${q}`)
  },
  statsUnpriced: (from: string, to: string) =>
    get<StatsUnpricedResponse>(`/api/stats/unpriced?from=${from}&to=${to}`),

  /** 录入手工价。成功后后端立刻重算该模型的未定价记录。 */
  saveManualPrice: (body: {
    model: string
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    note?: string
  }) =>
    send<{ ok: boolean; reprice: { model: string; filled: number; remaining: number } }>(
      "POST",
      "/api/prices/manual",
      body
    ),

  deleteManualPrice: (model: string) =>
    send<{ ok: boolean; model: string }>(
      "DELETE",
      `/api/prices/manual/${encodeURIComponent(model)}`
    ),

  /** 恢复官方价：把用手工价算过的记录改回官方价，并删掉手工价 */
  restoreOfficialPrice: (model: string) =>
    send<{ ok: boolean; model: string; rows: number; newSource: string | null }>(
      "POST",
      `/api/prices/manual/${encodeURIComponent(model)}/restore`
    ),

  /** 按峰谷重算历史（显式动作，会改已算过的金额） */
  repriceByPeriod: () =>
    send<{
      ok: boolean
      beforeCents: number
      afterCents: number
      diffCents: number
      results: Array<{ model: string; rows: number; peakRows: number; offpeakRows: number }>
    }>("POST", "/api/prices/reprice-period", {}),

  /** 全局时间窗口口径（预算页和统计页共用） */
  windowSettings: () => get<WindowSettingsResponse>("/api/settings/window"),

  setWindowMode: (mode: WindowMode) =>
    send<{ ok: boolean } & WindowSettingsResponse>("POST", "/api/settings/window", { mode }),

  listManualPrices: () =>
    get<{ count: number; rows: Array<{ model: string; input: number; output: number; cache_read: number; cache_write: number; note: string | null; created_at: number; updated_at: number }> }>(
      "/api/prices/manual"
    ),

  listPriceAudit: (model?: string) =>
    get<{ rows: Array<{ id: number; at: number; action: string; model: string | null; detail: string | null; rows_affected: number }> }>(
      "/api/prices/audit" + (model ? `?model=${encodeURIComponent(model)}` : "")
    ),
}