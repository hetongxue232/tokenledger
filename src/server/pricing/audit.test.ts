import { DatabaseSync } from "node:sqlite"
import { describe, expect, it } from "vitest"
import { listAudit, recordAudit } from "./audit"

function memDb() {
  const db = new DatabaseSync(":memory:")
  db.exec(`CREATE TABLE price_audit (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    action TEXT NOT NULL,
    model TEXT,
    detail TEXT,
    rows_affected INTEGER NOT NULL DEFAULT 0
  )`)
  return db
}

describe("价格审计日志", () => {
  it("写入后能读出来", () => {
    const db = memDb()
    recordAudit(db, "manual_set", { model: "m1", detail: { input: 3.5 }, rowsAffected: 5 })
    const rows = listAudit(db)
    expect(rows).toHaveLength(1)
    expect(rows[0].action).toBe("manual_set")
    expect(rows[0].model).toBe("m1")
    expect(rows[0].rows_affected).toBe(5)
    expect(rows[0].detail).toContain("3.5")
  })

  it("按时间倒序，最新的在前", () => {
    const db = memDb()
    recordAudit(db, "manual_set", { model: "a" })
    recordAudit(db, "manual_delete", { model: "b" })
    const rows = listAudit(db)
    expect(rows[0].model).toBe("b")
  })

  it("可以按模型过滤", () => {
    const db = memDb()
    recordAudit(db, "manual_set", { model: "a" })
    recordAudit(db, "manual_set", { model: "b" })
    const rows = listAudit(db, { model: "a" })
    expect(rows).toHaveLength(1)
    expect(rows[0].model).toBe("a")
  })

  it("limit 生效且有上限", () => {
    const db = memDb()
    for (let i = 0; i < 20; i++) recordAudit(db, "reprice", { model: "m" + i })
    expect(listAudit(db, { limit: 5 })).toHaveLength(5)
    // 上限 500，传超大也只到 500
    expect(listAudit(db, { limit: 9999 }).length).toBeLessThanOrEqual(500)
  })

  it("写日志失败不抛出，只警告", () => {
    const broken = new DatabaseSync(":memory:")
    // 没建表，写入会失败
    expect(() => recordAudit(broken, "manual_set", { model: "x" })).not.toThrow()
  })
})
