import { Select } from "@/components/ui/select"

/**
 * 模型 / 服务商筛选。
 *
 * 筛选在服务端做（SQL WHERE），不是前端过滤表格——
 * 这样合计金额、行数、分组小计都会跟着变，不会出现
 * 「表里少了行、汇总还是全量」的错位。
 */
export function FilterBar({
  models,
  providers,
  model,
  provider,
  onModel,
  onProvider,
  onReset,
  activeCount,
}: {
  models: string[]
  providers: string[]
  model: string
  provider: string
  onModel: (v: string) => void
  onProvider: (v: string) => void
  onReset: () => void
  activeCount: number
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
      <span className="text-[10px] text-muted-foreground">筛选</span>

      <Select value={model} onChange={(e) => onModel(e.target.value)} className="h-7 text-[11px]">
        <option value="">全部模型</option>
        {models.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </Select>

      <Select value={provider} onChange={(e) => onProvider(e.target.value)} className="h-7 text-[11px]">
        <option value="">全部服务商</option>
        {providers.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </Select>

      {activeCount > 0 && (
        <>
          <button
            onClick={onReset}
            className="h-7 rounded border border-border px-2 text-[11px] text-muted-foreground hover:text-foreground"
          >
            清除筛选
          </button>
          <span className="text-[10px] text-warn">已筛选，合计为筛选后结果</span>
        </>
      )}
    </div>
  )
}
