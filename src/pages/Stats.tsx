import { useCallback, useEffect, useMemo, useState } from "react"
import { api } from "@/api/client"
import { Alert } from "@/components/ui/alert"
import { Select } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs } from "@/components/ui/tabs"
import { MiniBar, PlainTh, SortableTh } from "@/components/ui/sortable-th"
import { ShareStack, type StackSegment } from "@/components/ShareStack"
import { UnpricedPanel } from "@/components/UnpricedPanel"
import { ManualPricePanel } from "@/components/ManualPricePanel"
import { formatCents, formatInt, setCurrency } from "@/lib/format"
import {
  cacheRatio,
  decorateDaily,
  groupModels,
  isCumulativeComplete,
  sortRows,
  withCumulative,
  type DailyRow,
  type GroupId,
  type ModelRow,
  type SortDir,
} from "@/lib/stats"
import type { StatsDailyResponse, StatsModelResponse, StatsUnpricedResponse } from "@/types"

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
  const [unpriced, setUnpriced] = useState<StatsUnpricedResponse | null>(null)
  const [err, setErr] = useState<string | null>(null)

  /**
   * 分组折叠状态放在 Stats 里，不放 ModelPane 里。
   * 放子组件的话，切 tab 会卸载重挂，折叠状态就被重置回展开了。
   */
  const [collapsed, setCollapsed] = useState<Record<GroupId, boolean>>({
    official: false,
    external: false,
  })
  const toggleGroup = useCallback((id: GroupId) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
  }, [])

  const load = useCallback(() => {
    const to = isoDate(new Date())
    const from = isoDate(new Date(Date.now() - days * 864e5))
    setErr(null)
    Promise.all([api.statsDaily(from, to), api.statsByModel(from, to), api.statsUnpriced(from, to)])
      .then(([d, m, u]) => {
        setCurrency(d.currency)
        setDaily(d)
        setModels(m)
        setUnpriced(u)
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
  /** 分组后的模型行。组内占比和累计在 groupModels 里各自算。 */
  const groups = useMemo(() => {
    if (!models) return []
    return groupModels(models.rows as ModelRow[], (id) =>
      id === "official" ? "官方模型" : "外部接入"
    )
  }, [models])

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
          { value: "model", label: "按模型", count: models?.totals.models || undefined },
        ]}
      />

      {dim === "day" ? (
        <DailyPane rows={dayRows} data={daily} />
      ) : (
        <ModelPane groups={groups} data={models} collapsed={collapsed} onToggleGroup={toggleGroup} />
      )}

      <UnpricedPanel data={unpriced} currency={daily?.currency} onRepriced={load} />
      <ManualPricePanel onChanged={load} />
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
/* ------------------------------------------------------------------ *//* ------------------------------------------------------------------ */
/* 按模型（按来源分组）                                                 */
/* ------------------------------------------------------------------ */

type ModelKey = keyof ModelRow

function ModelPane({
  groups,
  data,
  collapsed,
  onToggleGroup,
}: {
  groups: Array<{
    id: GroupId
    label: string
    costCents: number
    requests: number
    unpriced: number
    rows: ModelRow[]
  }>
  data: StatsModelResponse | null
  collapsed: Record<GroupId, boolean>
  onToggleGroup: (id: GroupId) => void
}) {
  /**
   * 排序状态按组独立保存。
   * 用 Record 而不是共享一个 state，是为了「点官方组表头不影响外部组」。
   */
  const [sortByGroup, setSortByGroup] = useState<
    Record<GroupId, { key: ModelKey | null; dir: SortDir }>
  >({
    official: { key: null, dir: "desc" },
    external: { key: null, dir: "desc" },
  })

  const onSort = (groupId: GroupId, key: ModelKey) => {
    setSortByGroup((prev) => {
      const cur = prev[groupId]
      const next =
        cur.key === key
          ? { key, dir: (cur.dir === "asc" ? "desc" : "asc") as SortDir }
          : { key, dir: "asc" as SortDir }
      return { ...prev, [groupId]: next }
    })
  }

  /**
   * 排序 → 再按组内顺序重算累计。
   * 顺序不能反：先重算再排序，累计值就跟着错位了。
   */
  const prepared = useMemo(() => {
    return groups.map((g) => {
      const st = sortByGroup[g.id]
      const sorted = sortRows(g.rows, st.key, st.dir) as ModelRow[]
      return { ...g, rows: withCumulative(sorted) as ModelRow[] }
    })
  }, [groups, sortByGroup])

  const external = data?.groups?.find((x) => x.id === "external")
  const externalCost = external?.costCents ?? 0
  const totalCost = data?.totals.costCents ?? 0

  const peak = useMemo(() => {
    const all = groups.flatMap((g) => g.rows)
    return Math.max(...all.map((r) => r.cost_cents), 1)
  }, [groups])

  if (!data) return <div className="py-8 text-center text-xs text-muted-foreground">加载中…</div>

  const stackSegments: StackSegment[] = groups.flatMap((g) =>
    g.rows.map((r) => ({
      label: `${r.model}（${g.label}）`,
      share: r.share,
      cum: r.cum,
      costCents: r.cost_cents,
      requests: r.requests,
    }))
  )

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap gap-6 rounded-md border border-border bg-card px-4 py-3">
        <Stat label="总计" value={formatCents(data.totals.costCents)} />
        <Stat label="模型数" value={String(data.totals.models)} />
        <Stat label="请求数" value={formatInt(data.totals.requests)} />
        <Stat
          label="外部接入合计"
          value={formatCents(externalCost)}
          tone="warn"
          sub={totalCost > 0 ? `占全量 ${((externalCost / totalCost) * 100).toFixed(1)}%` : undefined}
        />
        <Stat
          label="未定价"
          value={String(data.totals.unpricedRequests)}
          tone={data.totals.unpricedRequests > 0 ? "warn" : undefined}
        />
      </div>

      <div className="rounded-md border border-border bg-card px-4 py-3">
        <div className="mb-2 flex items-baseline justify-between text-[10px] text-muted-foreground">
          <span>
            金额构成 · 各组内部独立占比{" "}
            <span className="text-[9px] opacity-60">悬停看具体数字</span>
          </span>
          <span>官方与外部各自 100%</span>
        </div>
        <ShareStack segments={stackSegments} />
        <div className="mt-2 flex flex-wrap gap-3.5 text-[10px] text-muted-foreground">
          {groups.map((g) => (
            <span key={g.id} className="inline-flex items-center gap-1">
              <i className="inline-block size-[7px] rounded-sm bg-white/25" />
              {g.label} {formatCents(g.costCents)}
            </span>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-md border border-border">
        <Table>
          {/* 没有整体表头：每个分组自带一行可排序表头，避免出现两层表头 */}
          <TableBody>
            {prepared.map((g) => {
              const isCollapsed = collapsed[g.id] ?? false
              const st = sortByGroup[g.id]
              const empty = g.rows.length === 0

              return [
                /* ---------- 分组标题行 ---------- */
                <TableRow
                  key={`group-${g.id}`}
                  className="cursor-pointer select-none border-y border-border bg-white/[0.04] hover:bg-white/[0.07]"
                  onClick={() => onToggleGroup(g.id)}
                  aria-expanded={!isCollapsed}
                >
                  <TableCell colSpan={10} className="py-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-block w-3 text-[10px] text-muted-foreground">
                        {isCollapsed ? "▶" : "▼"}
                      </span>
                      <span className="text-xs font-medium">
                        {g.label}
                        {g.id === "external" && (
                          <span className="ml-1.5 rounded bg-warn/15 px-1.5 py-px text-[9px] text-warn">
                            第三方接入
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {g.rows.length} 个模型 · {formatInt(g.requests)} 次请求
                      </span>
                      <span className="ml-auto text-xs tabular-nums">{formatCents(g.costCents)}</span>
                      <span className="w-14 text-right text-[10px] tabular-nums text-muted-foreground">
                        组内 100%
                      </span>
                    </div>
                  </TableCell>
                </TableRow>,

                /* ---------- 组内表头（可排序） ---------- */
                !isCollapsed && !empty && (
                  <TableRow key={`head-${g.id}`} className="hover:bg-transparent">
                    <SortableTh
                      label="模型 / 服务商"
                      sortKey="model"
                      activeKey={st.key}
                      dir={st.dir}
                      onSort={(k) => onSort(g.id, k)}
                      className="min-w-[190px] pl-8"
                    />
                    <SortableTh
                      label="金额"
                      sortKey="cost_cents"
                      activeKey={st.key}
                      dir={st.dir}
                      onSort={(k) => onSort(g.id, k)}
                      align="right"
                    />
                    <PlainTh>相对最大</PlainTh>
                    <SortableTh
                      label="占比"
                      sortKey="share"
                      activeKey={st.key}
                      dir={st.dir}
                      onSort={(k) => onSort(g.id, k)}
                      align="right"
                    />
                    <SortableTh
                      label="累计占比"
                      sortKey="cum"
                      activeKey={st.key}
                      dir={st.dir}
                      onSort={(k) => onSort(g.id, k)}
                      align="right"
                    />
                    <SortableTh
                      label="请求"
                      sortKey="requests"
                      activeKey={st.key}
                      dir={st.dir}
                      onSort={(k) => onSort(g.id, k)}
                      align="right"
                    />
                    <SortableTh
                      label="输入+输出"
                      sortKey="tokens"
                      activeKey={st.key}
                      dir={st.dir}
                      onSort={(k) => onSort(g.id, k)}
                      align="right"
                    />
                    <SortableTh
                      label="缓存读"
                      sortKey="cache_read"
                      activeKey={st.key}
                      dir={st.dir}
                      onSort={(k) => onSort(g.id, k)}
                      align="right"
                    />
                    <SortableTh
                      label="活跃区间"
                      sortKey="first_day"
                      activeKey={st.key}
                      dir={st.dir}
                      onSort={(k) => onSort(g.id, k)}
                      align="right"
                    />
                    <PlainTh align="right">未定价</PlainTh>
                  </TableRow>
                ),

                /* ---------- 组内数据行 ---------- */
                !isCollapsed &&
                  !empty &&
                  g.rows.map((r) => (
                    <TableRow key={`${g.id}-${r.model}`}>
                      <TableCell className="min-w-[190px] pl-8">
                        <div className="whitespace-nowrap font-medium">{r.model}</div>
                        <div className="whitespace-nowrap text-[10px] text-muted-foreground">
                          {r.providers ?? "—"}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatCents(r.cost_cents)}
                      </TableCell>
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
                  )),

                /* ---------- 空组提示 ---------- */
                !isCollapsed && empty && (
                  <TableRow key={`empty-${g.id}`} className="hover:bg-transparent">
                    <TableCell colSpan={10} className="py-5 text-center text-xs text-muted-foreground">
                      {g.label}没有数据
                    </TableCell>
                  </TableRow>
                ),
              ]
            })}
          </TableBody>
        </Table>
      </div>

      <div className="text-[10px] text-muted-foreground">
        点分组标题收起/展开 · 各组排序互相独立 · 占比与累计占比均按组内合计计算
      </div>
    </div>
  )
}
function Stat({
  label,
  value,
  tone,
  sub,
}: {
  label: string
  value: string
  tone?: "warn" | "accent"
  sub?: string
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
      {sub && <span className="text-[9px] text-muted-foreground">{sub}</span>}
    </div>
  )
}