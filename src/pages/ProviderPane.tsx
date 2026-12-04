import { useCallback, useState } from "react"
import { api } from "@/api/client"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { MiniBar } from "@/components/ui/sortable-th"
import { formatCents, formatInt } from "@/lib/format"
import type { StatsModelResponse, StatsProviderResponse } from "@/types"

/**
 * 按服务商视图。
 *
 * 每一行是一个网关，点开看它下面跑了哪些模型、各花多少。
 * 展开时用 /api/stats/by-model?provider=X 拿明细，金额是服务端按该网关过滤后算的，
 * 和上面那行的合计对得上。
 */
export function ProviderPane({
  data,
  from,
  to,
}: {
  data: StatsProviderResponse | null
  from: string
  to: string
}) {
  const [open, setOpen] = useState<Record<string, StatsModelResponse | null>>({})

  const toggle = useCallback(
    (provider: string) => {
      setOpen((prev) => {
        const next = { ...prev }
        if (provider in next) {
          delete next[provider]
          return next
        }
        next[provider] = null
        api
          .statsByProviderExact(from, to, provider)
          .then((d) => setOpen((cur) => ({ ...cur, [provider]: d })))
          .catch(() => setOpen((cur) => ({ ...cur, [provider]: null })))
        return next
      })
    },
    [from, to]
  )

  if (!data) return <div className="py-8 text-center text-xs text-muted-foreground">加载中…</div>

  const peak = Math.max(...data.rows.map((r) => r.cost_cents), 1)
  const total = data.totals.costCents
  let acc = 0

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap gap-6 rounded-md border border-border bg-card px-4 py-3">
        <Stat label="总计" value={formatCents(total)} />
        <Stat label="服务商数" value={String(data.totals.providers)} />
        <Stat label="请求数" value={formatInt(data.totals.requests)} />
        <Stat label="未定价" value={String(data.totals.unpricedRequests)} />
      </div>

      <div className="overflow-hidden rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="min-w-[180px]">服务商</TableHead>
              <TableHead>来源</TableHead>
              <TableHead className="text-right">模型数</TableHead>
              <TableHead className="text-right">金额</TableHead>
              <TableHead>相对最大</TableHead>
              <TableHead className="text-right">占比</TableHead>
              <TableHead className="text-right">累计占比</TableHead>
              <TableHead className="text-right">请求</TableHead>
              <TableHead className="text-right">活跃区间</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.map((r) => {
              const isOpen = r.provider in open
              const detail = open[r.provider]
              const share = total > 0 ? (r.cost_cents / total) * 100 : 0
              acc += share
              return [
                <TableRow key={r.provider} className="cursor-pointer">
                  <TableCell className="whitespace-nowrap pl-3 font-medium" onClick={() => toggle(r.provider)}>
                    <span className="mr-1.5 inline-block w-2.5 text-[9px] text-muted-foreground">
                      {isOpen ? "▼" : "▶"}
                    </span>
                    {r.provider}
                  </TableCell>
                  <TableCell>
                    <span
                      className={
                        "rounded px-1.5 py-px text-[9px] " +
                        (r.group === "external"
                          ? "bg-warn/15 text-warn"
                          : "bg-white/10 text-muted-foreground")
                      }
                    >
                      {r.groupLabel}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {r.modelCount}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatCents(r.cost_cents)}
                  </TableCell>
                  <TableCell className="w-[13%]">
                    <MiniBar ratio={(r.cost_cents / peak) * 100} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {share.toFixed(1)}%
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-[#a5b4fc]">
                    {acc.toFixed(1)}%
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatInt(r.requests)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right text-[11px] tabular-nums text-muted-foreground">
                    {r.first_day.slice(5)} → {r.last_day.slice(5)}
                  </TableCell>
                </TableRow>,

                isOpen &&
                  (detail ? (
                    detail.rows.map((d) => (
                      <TableRow key={r.provider + "-" + d.model} className="bg-white/[0.02]">
                        <TableCell className="pl-9 text-[11px] text-muted-foreground">
                          └ {d.model}
                        </TableCell>
                        <TableCell colSpan={2} />
                        <TableCell className="text-right text-[11px] tabular-nums">
                          {formatCents(d.cost_cents)}
                        </TableCell>
                        <TableCell colSpan={3} />
                        <TableCell className="text-right text-[11px] tabular-nums text-muted-foreground">
                          {formatInt(d.requests)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right text-[11px] tabular-nums text-muted-foreground">
                          {d.first_day.slice(5)} → {d.last_day.slice(5)}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow key={r.provider + "-loading"}>
                      <TableCell colSpan={9} className="pl-9 text-[11px] text-muted-foreground">
                        明细加载中…
                      </TableCell>
                    </TableRow>
                  )),
              ]
            })}
          </TableBody>
        </Table>
      </div>

      <div className="text-[10px] text-muted-foreground">
        点服务商名展开它下面的模型 · 金额为入库时定值 · 占比按当前筛选结果算
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <span className="text-sm font-medium tabular-nums">{value}</span>
    </div>
  )
}