// 所有金额都用「分」这个整数单位，接口里不传带小数的美元，避免算出 0.30000000000000004。
export function formatCents(cents: number | null): string {
  if (cents === null) return "—"
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  })
}

export function formatPct(pct: number | null): string {
  if (pct === null) return "—"
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`
}

export function formatInt(n: number): string {
  return n.toLocaleString("en-US")
}