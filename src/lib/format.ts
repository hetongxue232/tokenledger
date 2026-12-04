// 所有金额都用「分」这个整数单位，接口里不传带小数的钱，避免算出 0.30000000000000004。

/** 当前显示用的币种。后端从价格表里读，前端通过接口拿到后缓存。 */
let currentCurrency = "CNY"

export function setCurrency(code: string | undefined) {
  if (!code) return
  currentCurrency = code.toUpperCase()
}

export function getCurrency(): string {
  return currentCurrency
}

/**
 * 把「分」格式化成带币种符号的字符串。
 * 人民币用 zh-CN 显示，美元用 en-US，这样小数点位置和符号都对。
 */
export function formatCents(cents: number | null): string {
  if (cents === null) return "—"
  const locale = currentCurrency === "CNY" ? "zh-CN" : "en-US"
  return (cents / 100).toLocaleString(locale, {
    style: "currency",
    currency: currentCurrency,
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
