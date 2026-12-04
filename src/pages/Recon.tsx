import { useCallback, useEffect, useState } from "react"
import { api } from "@/api/client"
import { DiffTable } from "@/components/DiffTable"
import { Alert } from "@/components/ui/alert"
import { Select } from "@/components/ui/select"
import { formatCents, formatInt, formatPct, setCurrency } from "@/lib/format"
import type { ReconResponse } from "@/types"

const RANGES = [
  { label: "近 7 天", days: 7 },
  { label: "近 30 天", days: 30 },
  { label: "近 90 天", days: 90 },
]

/**
 * 本地日期。不能用 toISOString()——那是 UTC，
 * 北京时间凌晨会算成昨天，西半球时区晚上会算成明天。
 */
function isoDate(d: Date) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function Recon() {
  const [days, setDays] = useState(30)
  const [vendor, setVendor] = useState("all")
  const [data, setData] = useState<ReconResponse | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(() => {
    const to = new Date()
    const from = new Date(Date.now() - days * 864e5)
    setErr(null)
    api
      .recon(isoDate(from), isoDate(to), vendor)
      .then((d) => {
        setCurrency(d.currency)
        setData(d)
      })
      .catch((e) => setErr(String(e.message ?? e)))
  }, [days, vendor])

  useEffect(() => {
    load()
  }, [load])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {RANGES.map((r) => (
            <option key={r.days} value={r.days}>
              {r.label}
            </option>
          ))}
        </Select>
        <Select value={vendor} onChange={(e) => setVendor(e.target.value)}>
          <option value="all">全部厂商</option>
          <option value="openai">OpenAI</option>
          <option value="anthropic">Anthropic</option>
          <option value="deepseek">DeepSeek</option>
        </Select>
        <button
          onClick={load}
          className="h-8 rounded-md border border-border px-2.5 text-xs text-muted-foreground hover:text-foreground"
        >
          重新拉取
        </button>
      </div>

      {err && <Alert tone="fail">接口不可用：{err}</Alert>}

      {data && (data.pendingCostRows ?? 0) > 0 && (
        <Alert tone="warn">
          有 {data.pendingCostRows} 条记录还没有算过成本。调一次{" "}
          <code className="text-foreground">POST /api/recon/backfill</code> 补上。
        </Alert>
      )}

      {data?.billedSource === "missing" && (
        <Alert tone="warn">
          未配置厂商账单源，差额无法计算。这不是「对上了」——是没得对。
        </Alert>
      )}

      {data && (
        <div className="flex gap-6 rounded-md border border-border bg-card px-4 py-3 text-sm">
          <Stat label="本地估算" value={formatCents(data.totals.localCents)} />
          <Stat label="厂商账单" value={formatCents(data.totals.billedCents)} />
          <Stat
            label="差额"
            value={`${formatCents(data.totals.diffCents)} ${formatPct(data.totals.diffPct)}`}
            tone={data.totals.diffPct !== null && Math.abs(data.totals.diffPct) > 10 ? "fail" : undefined}
          />
          <Stat label="未定价 tokens" value={formatInt(data.unpricedTokens)} />
          <Stat label="价格版本" value={data.priceVersion ?? "—"} />
        </div>
      )}

      <div className="rounded-md border border-border">
        {data ? <DiffTable rows={data.rows} /> : <div className="py-8 text-center text-xs text-muted-foreground">加载中…</div>}
      </div>

      {data && data.unpricedCount > 0 && (
        <Alert tone="muted">
          另有 {data.unpricedCount} 条记录未定价（{data.unpricedTokens.toLocaleString()} tokens），未计入上表。
        </Alert>
      )}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "fail" }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className={`tabular-nums ${tone === "fail" ? "text-fail" : ""}`}>{value}</span>
    </div>
  )
}