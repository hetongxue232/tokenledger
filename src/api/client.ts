import type {
  ReconResponse,
  BudgetResponse,
  StatsDailyResponse,
  StatsModelResponse,
  StatsUnpricedResponse,
} from "@/types"

// 页面拿数据的唯一入口。全部走 HTTP，不直接读数据库——
// 这样以后换成别的存储、或者套个桌面外壳，页面都不用改。
const BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8787"

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: { accept: "application/json" } })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json() as Promise<T>
}

export const api = {
  recon: (from: string, to: string, vendor = "all") =>
    get<ReconResponse>(`/api/recon?from=${from}&to=${to}&vendor=${vendor}`),
  budget: () => get<BudgetResponse>("/api/budget"),
  statsDaily: (from: string, to: string) =>
    get<StatsDailyResponse>(`/api/stats/daily?from=${from}&to=${to}`),
  statsByModel: (from: string, to: string) =>
    get<StatsModelResponse>(`/api/stats/by-model?from=${from}&to=${to}`),
  statsUnpriced: (from: string, to: string) =>
    get<StatsUnpricedResponse>(`/api/stats/unpriced?from=${from}&to=${to}`),
}