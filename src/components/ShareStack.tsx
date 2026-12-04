import { useRef, useState } from "react"
import { formatCents, formatInt } from "@/lib/format"
import { isCumulativeComplete } from "@/lib/stats"

export interface StackSegment {
  label: string
  share: number
  cum: number
  costCents: number
  requests: number
}

/**
 * 金额构成条。按占比切段，悬停看数值。
 *
 * 提示框用手写定位而不是 radix Tooltip：这里要跟着鼠标走，
 * 而且要能贴边翻转，radix 的默认锚点做不到这个效果。
 */
export function ShareStack({ segments }: { segments: StackSegment[] }) {
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const onMove = (e: React.MouseEvent, index: number) => {
    const box = wrapRef.current?.getBoundingClientRect()
    if (!box) return
    setHover({ index, x: e.clientX - box.left, y: e.clientY - box.top })
  }

  const active = hover ? segments[hover.index] : null

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex h-3 overflow-hidden rounded-full">
        {segments.map((s, i) => (
          <div
            key={s.label}
            onMouseMove={(e) => onMove(e, i)}
            onMouseLeave={() => setHover(null)}
            className="h-full transition-[filter] hover:brightness-125"
            style={{
              width: `${s.share.toFixed(3)}%`,
              background: `hsl(${240 - i * 16}, 65%, 58%)`,
              marginRight: i === segments.length - 1 ? 0 : 1,
            }}
          />
        ))}
      </div>

      {active && hover && (
        <div
          className="pointer-events-none absolute z-50 whitespace-nowrap rounded-md border border-border bg-[#1c1c21] px-2.5 py-1.5 text-[11px] leading-relaxed shadow-xl"
          style={{
            left: hover.x + 12,
            top: hover.y + 18,
            transform: hover.x > (wrapRef.current?.offsetWidth ?? 0) - 180 ? "translateX(-100%) translateX(-24px)" : undefined,
          }}
        >
          <div className="mb-0.5 font-medium text-foreground">{active.label}</div>
          <div className="text-muted-foreground">
            金额 <span className="text-foreground">{formatCents(active.costCents)}</span>
          </div>
          <div className="text-muted-foreground">
            占比 <span className="text-foreground">{active.share.toFixed(1)}%</span>
            {" · "}累计{" "}
            <span className={isCumulativeComplete(active.cum) ? "text-ok" : "text-foreground"}>
              {active.cum.toFixed(1)}%
            </span>
          </div>
          <div className="text-muted-foreground">
            请求 <span className="text-foreground">{formatInt(active.requests)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
