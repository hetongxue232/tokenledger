import { serve } from "@hono/node-server"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { reconRoutes } from "./api/recon"
import { budgetRoutes } from "./api/budget"

const app = new Hono()

// 本地单用户：只允许本机前端访问
app.use("*", cors({ origin: ["http://localhost:5173", "http://127.0.0.1:5173"] }))

app.get("/api/health", (c) =>
  c.json({ ok: true, version: "0.1.0", db: "uninitialized", sources: [] })
)

app.route("/api/recon", reconRoutes)
app.route("/api/budget", budgetRoutes)

app.notFound((c) => c.json({ error: "not_found", path: c.req.path }, 404))

const port = Number(process.env.PORT ?? 8787)
const host = process.env.HOST ?? "127.0.0.1"

serve({ fetch: app.fetch, port, hostname: host }, (info) => {
  console.log(`tokenledger api → http://${info.address}:${info.port}`)
})
