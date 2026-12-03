import type { ReconResponse, BudgetResponse } from "@/types"

// 前端唯一数据入口。只走 HTTP，绝不直接读 SQLite。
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
}
