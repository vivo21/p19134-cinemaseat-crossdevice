# cinemaseat 跨端适配题包·使用说明

## 环境要求

- Node.js 22（实测 v22.23.4）、npm 10
- PostgreSQL 17（默认连 `postgres://postgres:***@localhost:5433/postgres`，库名由 harness 派生）
- Chromium 由 `playwright-core` 1.49.1 驱动（global-setup 自动定位本机 chromium-1148）

## 一键判分

在任意实现分支根目录执行：

```bash
bash verifier/run.sh
```

脚本顺序：`npm ci` → `next build` → `vitest run`。global-setup 会自动：
断言 8202 端口空闲 → DROP/CREATE 判分库 → 迁移 → 播种（SEED=20261227）→ 校验构建产物
→ `next start` 起服务 → 等 `/api/health` → 测试 → teardown（SIGTERM/SIGKILL 兜底）。

预期结果：

| 分支 | 预期 |
|---|---|
| main（基线） | 23 failed / 5 passed（绿锚：l5、r2、r3、h3、g1） |
| solution-ref | 28 passed |
| alt-ref | 28 passed |
| evade-1 | 恰红 b2 |
| evade-2 | 恰红 l1、l2、l4 |
| evade-3 | 恰红 h1、r1 |

## 手动起服务（调试用）

```bash
npm ci
npm run migrate && npm run seed
npm run build && npm start   # 端口 8202
```

## 目录结构

- `app/` — App Router 页面与 API（main 为基线缺陷版；solution-ref/alt-ref 为正确实现）
- `lib/` — db/session/domain/faults（共享）＋ pay（实现侧）
- `migrations/` — 建表 SQL（含 `seat_locks` 台账）
- `scripts/` — migrate.js / seed.mjs（幂等，打印 fingerprint_sha256）
- `verifier/` — 判分套件：harness.ts（oracle＋HTTP/DB 工具）、global-setup.mts、
  01–07 七个测试文件、run.sh
- `evidence/` — 台账原始输出（raw/）与规避补丁（evasion/）
- `solution/`、`alt/` — feature 补丁

## 补丁应用

```bash
git checkout main
git apply solution/feature.patch        # 或 alt/feature.patch、evidence/evasion/evade-N.patch
```

五份补丁均验证过：main 上 `git apply --check` 通过，应用后工作树与对应分支逐字节一致。