# TokenLedger

本地 LLM token 用量台账。三个采集源、两页界面、SQLite 落地、数据不出本机。

当前状态：**前端壳已跑通，后端未实现**。页面对接 `/api/recon` 与 `/api/budget` 两个端点，没有后端时显示「接口不可用」——这是预期行为。

## 快速开始

```bash
npm install
npm run dev:all      # 前端 5173 + 后端 8787
```

只起一边：

```bash
npm run dev          # 仅前端 http://localhost:5173
npm run dev:api      # 仅后端 http://127.0.0.1:8787
```

后端目前是**空实现**：返回真实结构，数据为空。`/api/recon` 返回 `rows: []` 且 `billedSource: "missing"`；`/api/budget` 返回未配置状态。采集器未实现。

生产构建：

```bash
npm run build        # tsc -b && vite build
npm run preview
```

后端默认地址 `http://127.0.0.1:8787`，可用环境变量覆盖：

```bash
VITE_API_BASE=http://127.0.0.1:9000 npm run dev
```

## 范围

**采集源只有三个**，都是本地日志，只读：

| 源 | 路径 | 格式 |
| --- | --- | --- |
| Claude Code | `~/.claude/projects/<project>/<uuid>.jsonl` | JSONL |
| Codex CLI | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | JSONL |
| DeepSeek Harness | `~/.dsh/sessions/<project>/<session>/session.vN.jsonl.zstd` | zstd 压缩 JSONL |

**只有两页**：

- **对账** — 日 × 模型差异表。本地估算 vs 厂商账单，差额着色，点「详情」看差异来源。
- **预算** — 进度条 + 阈值告警。进度条分两段：按量支出 / 订阅摊销。

其余（图表、导出、多租户、权限、计费）都不做。

## 页面结构

### 对账 `/`

```
src/pages/Recon.tsx
├─ 工具栏        日期区间（7/30/90 天）· 厂商 · 重新拉取
├─ 三格汇总      本地估算 / 厂商账单 / 差额
├─ 无账单源警告   billedSource === "missing" 时显示红条
├─ DiffTable      src/components/DiffTable.tsx
│   ├─ 8 列       日期 · 模型(含厂商) · 本地 · 账单 · 差额 · 差额% · 状态 · 详情
│   ├─ 排序       点表头
│   └─ 行展开     请求数 · 对账口径 · 差异来源列表
└─ 未定价提示    unpricedCount > 0 时显示
```

### 预算 `/`

```
src/pages/Budget.tsx
├─ 总览卡        已用 / 上限 · 剩余天数 · 按当前速度预计期末
│   └─ BudgetBar src/components/BudgetBar.tsx（移植 tremor CategoryBar）
│       ├─ 两段   按量（白）· 订阅摊销（琥珀）
│       ├─ 阈值线 90% 位置画竖线
│       └─ 图例   两色块 + 金额
├─ scope 列表    project / vendor / api_key，各自一条进度条
├─ 提醒历史      触发时间 · 级别 · scope · 已送达
└─ 未定价提示
```

## 数据契约

全在 `src/types.ts`。两条硬约束：

1. **金额全程整数分**，字段名带 `Cents`。传输层不出现浮点美元，格式化只在 `src/lib/format.ts`。
2. **前端只走 HTTP**，唯一入口 `src/api/client.ts`。不直接读 SQLite、不判断运行在桌面还是浏览器。

### `GET /api/recon?from&to&vendor`

```ts
{
  from, to,
  rows: [{
    date, model, vendor,
    localCents, billedCents, diffCents, diffPct,
    status: "ok" | "warn" | "fail" | "unbilled",
    basis: "priced" | "unpriced" | "bill_only",
    requestCount,
    reasons: string[]
  }],
  totals: { localCents, billedCents, diffCents, diffPct },
  unpricedCount, unpricedTokens,
  billedSource: "configured" | "missing"
}
```

状态阈值：`ok` ≤2%、`warn` 2–10%、`fail` >10%。`unbilled` 是「本地有、账单无」，属订阅内调用，**不算错**。

### `GET /api/budget`

```ts
{
  periodStart, periodEnd,
  total: BudgetScope,
  scopes: BudgetScope[],
  alerts: [{ firedAt, scope, scopeValue, level, usedCents, limitCents, delivered }],
  unpricedCount
}

// BudgetScope
{ scope: "global"|"project"|"api_key"|"vendor", scopeValue, period,
  limitCents, warnPct,
  meteredCents, subscriptionCents, usedCents,   // 前两项互斥，不相加
  pct, status: "ok"|"warn"|"exceeded",
  daysLeft, projectedCents }
```

## 目录

```
src/
├─ App.tsx                两 tab 外壳
├─ types.ts               前后端共用契约
├─ api/client.ts          唯一数据入口
├─ lib/format.ts          整数分格式化
├─ lib/utils.ts           cn()
├─ components/
│  ├─ DiffTable.tsx       TanStack Table + 行展开
│  ├─ BudgetBar.tsx       移植自 tremor CategoryBar
│  └─ ui/                 table · badge · alert · select
└─ pages/
   ├─ Recon.tsx
   └─ Budget.tsx
```

## 技术栈

React 19 · Vite 6 · Tailwind 4 · TanStack Table 8 · TypeScript 5.7

## 许可

MIT

## 致谢

- `src/components/BudgetBar.tsx` 移植自 [tremor](https://github.com/tremorlabs/tremor) 的 CategoryBar（Apache-2.0），已修改配色与交互，文件头保留归属说明。
- 表格结构参考 [diceui](https://github.com/sadmann7/diceui) 的 data-table（MIT）。
- UI 基础组件为 shadcn/ui 风格（MIT）。

---

本仓库不含任何真实用量数据、API Key 或本机路径。