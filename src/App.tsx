import { useState } from "react"
import { Recon } from "@/pages/Recon"
import { Budget } from "@/pages/Budget"
import { Stats } from "@/pages/Stats"
import { cn } from "@/lib/utils"

const TABS = [
  { id: "stats", label: "统计" },
  { id: "recon", label: "对账" },
  { id: "budget", label: "预算" },
] as const

export function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("stats")

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6">
      <header className="flex items-center gap-4">
        <h1 className="text-base font-semibold">TokenLedger</h1>
        <nav className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "h-7 rounded-md px-3 text-xs transition-colors",
                tab === t.id ? "bg-surface-hover text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {tab === "stats" && <Stats />}
        {tab === "recon" && <Recon />}
        {tab === "budget" && <Budget />}
      </main>
    </div>
  )
}