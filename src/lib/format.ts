// 金额全程整数分。传输层不出现浮点美元。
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
