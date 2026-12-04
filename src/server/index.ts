import { serve } from "@hono/node-server"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { config } from "./config"
import { openDb } from "./db/schema"
import { ingestDsh } from "./ingest/run"
import { reconRoutes } from "./api/recon"
import { budgetRoutes } from "./api/budget"
import { statsRoutes } from "./api/stats"
import { pricesRoutes } from "./api/prices"
import { settingsRoutes } from "./api/settings"
import { loadPriceTable } from "./pricing/table"
import { loadBudgetConfig } from "./budget/config"

const db = openDb(config.dbPath)

const app = new Hono()
app.use("*", cors({ origin: ["http://localhost:5173", "http://127.0.0.1:5173"] }))

app.get("/api/health", (c) => {
  const row = db.prepare("SELECT COUNT(*) AS n FROM requests").get() as { n: number }
  return c.json({
    ok: true,
    version: "0.1.0",
    db: config.dbPath,
    sources: config.dshRoots,
    rows: row.n,
  })
})

app.post("/api/ingest", async (c) => {
  const force = c.req.query("force") === "1"
  const res = await ingestDsh(db, config.dshRoots, { force, table: loadPriceTable() })
  return c.json(res)
})

app.route("/api/recon", reconRoutes(db))
app.route("/api/budget", budgetRoutes(db))
app.route("/api/stats", statsRoutes(db))
app.route("/api/prices", pricesRoutes(db))
app.route("/api/settings", settingsRoutes())

app.notFound((c) => c.json({ error: "not_found", path: c.req.path }, 404))

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, async (info) => {
  console.log("tokenledger api -> http://" + info.address + ":" + info.port)
  console.log("dsh roots: " + (config.dshRoots.join(", ") || "(none)"))
  const pt = loadPriceTable()
  const res = await ingestDsh(db, config.dshRoots, { table: pt })
  console.log(
    "ingest: files=" + res.files + " parsed=" + res.parsed +
      " inserted=" + res.inserted + " skipped=" + res.skipped +
      (res.errors.length ? " errors=" + res.errors.length : "")
  )

  console.log("prices: " + pt.models.size + " 个模型, 版本 " + pt.version + " <- " + pt.source)
  const bc = loadBudgetConfig()
  console.log("budget: 上限 " + (bc.globalLimitCents / 100).toFixed(2) + " " +
    (bc.globalLimitCents > 0 ? "(已配置)" : "(未设上限)") + " <- " + bc.source)
})