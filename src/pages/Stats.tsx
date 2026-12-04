import { useCallback, useEffect, useMemo, useState } from "react"
import { api } from "@/api/client"
import { Alert } from "@/components/ui/alert"
import { Select } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs } from "@/components/ui/tabs"
import { MiniBar, PlainTh, SortableTh } from "@/components/ui/sortable-th"
import { ShareStack, type StackSegment } from "@/components/ShareStack"
import { formatCents, formatInt, setCurrency } from "@/lib/format"
import {
  cacheRatio,
  decorateDaily,
  decorateModel,
  isCumulativeComplete,
  sortRows,
  withCumulative,
  type DailyRow,
  type ModelRow,
  type SortDir,
} from "@/lib/stats"
import type { StatsDailyResponse, StatsModelResponse } from "@/types"

const RANGES = [
  { label: "近 7 天", days: 7 },
  { label: "近 30 天", days: 30 },
  { label: "近 90 天", days: 90 },
]

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10)
}

type Dim = "day" | "model"

export function Stats() {
  const [days, setDays] = useState(30)
  const [dim, setDim] = useState<Dim>("day")
  const [daily, setDaily] = useState<StatsDailyResponse | null>(null)
  const [models, setModels] = useState<StatsModelResponse | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(() => {
    const to = isoDate(new Date())
    const from = isoDate(new Date(Date.now() - days * 864e5))
    setErr(null)
    Promise.all([api.statsDaily(from, to), api.statsByModel(from, to)])
      .then(([d, m]) => {
        setCurrency(d.currency)
        setDaily(d)
        setModels(m)
      })
      .catch((e) => setErr(String(e.message ?? e)))
  }, [days])

  useEffect(() => {
    load()
  }, [load])

  const dayRows = useMemo(
    () => (daily ? decorateDaily(daily.rows, daily.totals.costCents) : []),
    [daily]
  )
  const modelRows = useMemo(
    () => (models ? decorateModel(models.rows, models.totals.costCents) : []),
    [models]
  )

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
        <button
          onClick={load}
          className="h-8 rounded-md border border-border px-2.5 text-xs text-muted-foreground hover:text-foreground"
        >
          重新拉取
        </button>
        <span className="ml-auto text-[11px] text-muted-foreground">
          {daily ? `${daily.from} → ${daily.to}` : ""}
          {daily?.priceVersion ? ` · 价格版本 ${daily.priceVersion}` : ""}
        </span>
      </div>

      {err && <Alert tone="fail">接口不可用：{err}</Alert>}

      <Tabs<Dim>
        value={dim}
        onValueChange={setDim}
        items={[
          { value: "day", label: "按天", count: dayRows.length || undefined },
          { value: "model", label: "按模型", count: modelRows.length || undefined },
        ]}
      />

      {dim === "day" ? (
        <DailyPane rows={dayRows} data={daily} />
      ) : (
        <ModelPane rows={modelRows} data={models} />
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* 按天                                                                */
/* ------------------------------------------------------------------ */

function DailyPane({ rows, data }: { rows: DailyRow[]; data: StatsDailyResponse | null }) {
  const [sortKey, setSortKey] = useState<keyof DailyRow | null>(null)
  const [dir, setDir] = useState<SortDir>("asc")

  const sorted = useMemo(() => sortRows(rows, sortKey, dir), [rows, sortKey, dir])
  const peak = useMemo(() => Math.max(...rows.map((r) => r.cost_cents), 1), [rows])
  const totalTokens = rows.reduce((s, r) => s + r.tokens, 0)
  const totalCache = rows.reduce((s, r) => s + r.cache_read, 0)

  const onSort = (key: keyof DailyRow) => {
    if (sortKey === key) setDir(dir === "asc" ? "desc" : "asc")
    else {
      setSortKey(key)
      setDir("asc")
    }
  }

  if (!data) return <div className="py-8 text-center text-xs text-muted-foreground">加载中…</div>

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap gap-6 rounded-md border border-border bg-card px-4 py-3">
        <Stat label="总计" value={formatCents(data.totals.costCents)} />
        <Stat label="天数" value={String(data.totals.days)} />
        <Stat label="请求数" value={formatInt(data.totals.requests)} />
        <Stat label="输入+输出" value={formatInt(totalTokens)} />
        <Stat label="缓存读" value={formatInt(totalCache)} />
        <Stat
          label="未定价"
          value={String(data.totals.unpricedRequests)}
          tone={data.totals.unpricedRequests > 0 ? "warn" : undefined}
        />
      </div>

      <div className="rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <SortableTh label="日期" sortKey="day" activeKey={sortKey} dir={dir} onSort={onSort} />
              <SortableTh label="请求" sortKey="requests" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <SortableTh label="金额" sortKey="cost_cents" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <PlainTh>相对峰值</PlainTh>
              <SortableTh label="占比" sortKey="share" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <SortableTh label="输入+输出" sortKey="tokens" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <SortableTh label="缓存读" sortKey="cache_read" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <PlainTh align="right">未定价</PlainTh>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  该区间没有数据
                </TableCell>
              </TableRow>
            )}
            {sorted.map((r) => (
              <TableRow key={r.day}>
                <TableCell className="tabular-nums text-muted-foreground">{r.day}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInt(r.requests)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatCents(r.cost_cents)}</TableCell>
                <TableCell className="w-[15%]">
                  <MiniBar ratio={(r.cost_cents / peak) * 100} />
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {r.share.toFixed(1)}%
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {formatInt(r.tokens)}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {formatInt(r.cache_read)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {r.unpriced > 0 ? <span className="text-warn">{r.unpriced}</span> : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="text-[10px] text-muted-foreground">
        点表头可排序 · 金额为入库时定值，不随价格表变化 · 未定价行不计入金额
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* 按模型                                                              */
/* ------------------------------------------------------------------ */

function ModelPane({ rows, data }: { rows: ModelRow[]; data: StatsModelResponse | null }) {
  const [sortKey, setSortKey] = useState<keyof ModelRow | null>(null)
  const [dir, setDir] = useState<SortDir>("desc")

  /**
   * 排序 → 再重算累计。顺序不能反。
   * 直接拿 decorateModel 算好的 cum 去排序，会出现「占比 0% 累计 100%」。
   */
  const sorted = useMemo(() => {
    const ordered = sortRows(rows, sortKey, dir) as ModelRow[]
    return withCumulative(ordered) as ModelRow[]
  }, [rows, sortKey, dir])

  const peak = useMemo(() => Math.max(...rows.map((r) => r.cost_cents), 1), [rows])
  const top3 = rows.slice(0, 3).reduce((s, r) => s + r.share, 0)

  const segments: StackSegment[] = useMemo(
    () =>
      rows.map((r) => ({
        label: r.model,
        share: r.share,
        cum: r.cum,
        costCents: r.cost_cents,
        requests: r.requests,
      })),
    [rows]
  )

  const onSort = (key: keyof ModelRow) => {
    if (sortKey === key) setDir(dir === "asc" ? "desc" : "asc")
    else {
      setSortKey(key)
      setDir("asc")
    }
  }

  if (!data) return <div className="py-8 text-center text-xs text-muted-foreground">加载中…</div>

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap gap-6 rounded-md border border-border bg-card px-4 py-3">
        <Stat label="总计" value={formatCents(data.totals.costCents)} />
        <Stat label="模型数" value={String(data.totals.models)} />
        <Stat label="请求数" value={formatInt(data.totals.requests)} />
        <Stat label="前 3 名占比" value={top3.toFixed(1) + "%"} tone="accent" />
        <Stat
          label="未定价"
          value={String(data.totals.unpricedRequests)}
          tone={data.totals.unpricedRequests > 0 ? "warn" : undefined}
        />
      </div>

      <div className="rounded-md border border-border bg-card px-4 py-3">
        <div className="mb-2 flex items-baseline justify-between text-[10px] text-muted-foreground">
          <span>
            金额构成 · 按模型 <span className="text-[9px] opacity-60">悬停看具体数字</span>
          </span>
          <span>
            前 1 名 {rows[0]?.cum.toFixed(1) ?? "0"}% · 前 3 名 {top3.toFixed(1)}% · 全部 100%
          </span>
        </div>
        <ShareStack segments={segments} />
        <div className="mt-2 flex flex-wrap gap-3.5 text-[10px] text-muted-foreground">
          {rows.slice(0, 5).map((r, i) => (
            <span key={r.model} className="inline-flex items-center gap-1">
              <i
                className="inline-block size-[7px] rounded-sm"
                style={{ background: `hsl(${240 - i * 16}, 65%, 58%)` }}
              />
              {r.model} {r.share.toFixed(1)}%
            </span>
          ))}
          {rows.length > 5 && <span>…其余 {rows.length - 5} 个</span>}
        </div>
      </div>

      <div className="rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <SortableTh
                label="模型 / 服务商"
                sortKey="model"
                activeKey={sortKey}
                dir={dir}
                onSort={onSort}
                className="min-w-[190px]"
              />
              <SortableTh label="金额" sortKey="cost_cents" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <PlainTh>相对最大</PlainTh>
              <SortableTh label="占比" sortKey="share" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <SortableTh label="累计占比" sortKey="cum" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <SortableTh label="请求" sortKey="requests" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <SortableTh label="输入+输出" sortKey="tokens" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <SortableTh label="缓存读" sortKey="cache_read" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <SortableTh label="活跃区间" sortKey="first_day" activeKey={sortKey} dir={dir} onSort={onSort} align="right" />
              <PlainTh align="right">未定价</PlainTh>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                  该区间没有数据
                </TableCell>
              </TableRow>
            )}
            {sorted.map((r) => (
              <TableRow key={r.model}>
                <TableCell className="min-w-[190px]">
                  <div className="whitespace-nowrap font-medium">{r.model}</div>
                  <div className="whitespace-nowrap text-[10px] text-muted-foreground">
                    {r.providers ?? "—"}
                  </div>
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatCents(r.cost_cents)}</TableCell>
                <TableCell className="w-[13%]">
                  <MiniBar ratio={(r.cost_cents / peak) * 100} />
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {r.share.toFixed(1)}%
                </TableCell>
                <TableCell
                  className={
                    "text-right tabular-nums " +
                    (isCumulativeComplete(r.cum) ? "text-ok" : "text-[#a5b4fc]")
                  }
                >
                  {r.cum.toFixed(1)}%
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatInt(r.requests)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {formatInt(r.tokens)}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
                  {formatInt(r.cache_read)}
                  <span className="ml-1 text-[9px]">{cacheRatio(r).toFixed(0)}%</span>
                </TableCell>
                <TableCell className="whitespace-nowrap text-right text-[11px] tabular-nums text-muted-foreground">
                  {r.first_day.slice(5)} → {r.last_day.slice(5)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {r.unpriced > 0 ? <span className="text-warn">{r.unpriced}</span> : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="text-[10px] text-muted-foreground">
        累计占比按当前显示顺序累加 · 到 100% 那行变绿，说明剩下的可以忽略
      </div>
    </div>
  )
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: "warn" | "accent"
}) {
  return (
    <div className="flex flex-col gap-px">
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <span
        className={
          "tabular-nums " +
          (tone === "warn" ? "text-warn" : tone === "accent" ? "text-[#a5b4fc]" : "")
        }
      >
        {value}
      </span>
    </div>
  )
}