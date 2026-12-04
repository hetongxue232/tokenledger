// 这个进度条改自 tremor 的 CategoryBar（Apache-2.0 许可）。
// 原版: https://github.com/tremorlabs/tremor/blob/main/src/components/CategoryBar/CategoryBar.tsx
// 改动: 换成项目自己的配色变量、固定成两段、把 marker 当阈值线用、去掉了 tooltip 依赖。
//
// 目前只支持「横着放、切成两段、画一条阈值线」这一种用法。
// 以后需要竖排或者更多分段，再回去对照原版改。
import { cn } from "@/lib/utils"

interface BudgetBarProps {
  values: number[]
  colors: string[]
  max: number
  marker?: number
  showLabels?: boolean
  className?: string
}

const toPct = (v: number, max: number) =>
  max > 0 ? Math.min(100, Math.max(0, (v / max) * 100)) : 0

/**
 * ponytail: 只支持水平两段式 + 阈值线。要竖排/多段交互时再换成完整 CategoryBar。
 */
export function BudgetBar({ values, colors, max, marker, showLabels, className }: BudgetBarProps) {
  const total = values.reduce((a, b) => a + b, 0)

  return (
    <div className={cn("w-full", className)}>
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-bar-track">
        <div className="flex h-full">
          {values.map((v, i) => (
            <div key={i} className={cn("h-full", colors[i])} style={{ width: `${toPct(v, max)}%` }} />
          ))}
        </div>
        {marker !== undefined && (
          <div
            className="absolute inset-y-0 w-[2px] bg-background"
            style={{ left: `${toPct(marker, max)}%` }}
            aria-hidden
          />
        )}
      </div>
      {showLabels && (
        <div className="mt-1.5 flex items-center gap-3 text-[11px] text-muted-foreground">
          {values.map((v, i) => (
            <span key={i} className="inline-flex items-center gap-1">
              <span className={cn("size-2 rounded-sm", colors[i])} />
              {(v / 100).toFixed(2)}
            </span>
          ))}
          <span className="ml-auto tabular-nums">{toPct(total, max).toFixed(1)}%</span>
        </div>
      )}
    </div>
  )
}