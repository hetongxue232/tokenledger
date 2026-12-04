import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * 极简 tab。只有两个维度，不值得引 radix 那一套。
 * 用 role=tablist / tab + aria-selected，键盘 Tab 键能走到。
 */
export function Tabs<T extends string>({
  value,
  onValueChange,
  items,
  className,
}: {
  value: T
  onValueChange: (v: T) => void
  items: Array<{ value: T; label: string; count?: number }>
  className?: string
}) {
  return (
    <div role="tablist" className={cn("flex gap-0.5 border-b border-border", className)}>
      {items.map((it) => {
        const active = it.value === value
        return (
          <button
            key={it.value}
            role="tab"
            aria-selected={active}
            onClick={() => onValueChange(it.value)}
            className={cn(
              "relative -mb-px flex items-center gap-1.5 border-b-2 border-transparent px-3.5 py-2 text-xs transition-colors",
              active
                ? "border-primary font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {it.label}
            {it.count !== undefined && (
              <span className="rounded bg-white/8 px-1.5 py-px text-[10px] text-muted-foreground">
                {it.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
