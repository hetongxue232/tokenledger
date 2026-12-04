import { useEffect, useState } from "react"
import { api } from "@/api/client"
import { BudgetBar } from "@/components/BudgetBar"
import { Alert } from "@/components/ui/alert"
import { formatCents, setCurrency } from "@/lib/format"
import type { BudgetResponse, BudgetScope } from "@/types"

export function Budget() {
  const [data, setData] = useState<BudgetResponse | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    api
      .budget()
      .then((d) => {
        setCurrency(d.currency)
        setData(d)
      })
      .catch((e) => setErr(String(e.message ?? e)))
  }, [])

  if (err) return <Alert tone="fail">接口不可用：{err}</Alert>
  if (!data) return <div className="py-8 text-center text-xs text-muted-foreground">加载中…</div>

  const t = data.total

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-md border border-border bg-card px-4 py-4">
        <div className="mb-2 flex items-baseline justify-between">
          <div className="text-sm">
            {data.windowLabel ?? "本期"}已用 <span className="tabular-nums">{formatCents(t.usedCents)}</span>
            <span className="ml-1.5 text-[10px] text-muted-foreground">
              {data.periodStart} → {data.periodEnd}
            </span>
            <span className="text-muted-foreground"> / 上限 {formatCents(t.limitCents)}</span>
          </div>
          <div className="text-xs text-muted-foreground">
            {t.daysLeft > 0 ? `剩 ${t.daysLeft} 天` : `共 ${data.windowDayCount ?? 0} 天`}
            {t.projectedCents !== null && (
              <>
                ，按当前速度整期 <span className="tabular-nums">{formatCents(t.projectedCents)}</span>
              </>
            )}
          </div>
        </div>

        <BudgetBar
          values={[t.meteredCents, t.subscriptionCents]}
          colors={["bg-bar-strong", "bg-warn/70"]}
          max={t.limitCents}
          marker={(t.limitCents * t.warnPct) / 100}
        />

        <div className="mt-2 flex items-center gap-4 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-sm bg-bar-strong" /> 按量 {formatCents(t.meteredCents)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-sm bg-warn/70" /> 订阅摊销 {formatCents(t.subscriptionCents)}
          </span>
          <span className="ml-auto tabular-nums">{t.pct.toFixed(1)}%</span>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        {data.scopes.map((s) => (
          <ScopeRow key={`${s.scope}:${s.scopeValue}:${s.period}`} s={s} />
        ))}
        {data.scopes.length === 0 && (
          <div className="rounded-md border border-border py-6 text-center text-xs text-muted-foreground">
            还没配预算。在 config.json 里加 budgets 即可。
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">提醒历史</h3>
        {data.alerts.length === 0 ? (
          <div className="text-xs text-muted-foreground">本期未触发提醒</div>
        ) : (
          <ul className="flex flex-col gap-1 text-xs">
            {data.alerts.map((a, i) => (
              <li key={i} className="flex gap-2 text-muted-foreground">
                <span className="tabular-nums">{a.firedAt.slice(0, 16).replace("T", " ")}</span>
                <span className={a.level === "exceeded" ? "text-fail" : "text-warn"}>
                  {a.level === "exceeded" ? "超支" : "预警"}
                </span>
                <span>
                  {a.scope}:{a.scopeValue} · {formatCents(a.usedCents)} / {formatCents(a.limitCents)}
                </span>
                <span className="ml-auto">{a.delivered ? "已送达" : "未送达"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.unpricedCount > 0 && (
        <Alert tone="muted">{data.unpricedCount} 条未定价记录未计入预算</Alert>
      )}
    </div>
  )
}

function ScopeRow({ s }: { s: BudgetScope }) {
  const tone =
    s.status === "exceeded" ? "border-fail/40" : s.status === "warn" ? "border-warn/40" : "border-border"

  return (
    <div className={`rounded-md border ${tone} bg-card px-4 py-3`}>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span>
          {s.scope}:<span className="font-medium">{s.scopeValue}</span>
          <span className="ml-2 text-muted-foreground">{s.period}</span>
        </span>
        <span className="tabular-nums text-muted-foreground">
          {formatCents(s.usedCents)} / {formatCents(s.limitCents)} · {s.pct.toFixed(0)}%
        </span>
      </div>
      <BudgetBar
        values={[s.meteredCents, s.subscriptionCents]}
        colors={["bg-bar-strong", "bg-warn/70"]}
        max={s.limitCents}
        marker={(s.limitCents * s.warnPct) / 100}
      />
      {s.status !== "ok" && (
        <div className={`mt-1.5 text-[11px] ${s.status === "exceeded" ? "text-fail" : "text-warn"}`}>
          {s.status === "exceeded" ? "已超支" : "接近上限"}
          {s.projectedCents !== null && ` · 预计期末 ${formatCents(s.projectedCents)}`}
        </div>
      )}
    </div>
  )
}