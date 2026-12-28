# p19134 题目说明：cinemaseat 影院选座购票·跨端适配

## 一、工单映射

工单 #19134「B5 跨端适配·Next.js 全栈·困难」，验收标准逐条对应：

| 工单 AC | 本包对应 |
|---|---|
| 1. 完整的「Next.js 全栈·跨端适配」题：任务说明、初始 workspace、参考解、verifier 齐全 | 本文件（任务说明）＋ `main` 分支（初始 workspace，带定向缺陷）＋ `solution-ref` / `alt-ref`（两套机制不同的正确实现）＋ `verifier/`（28 例判分套件） |
| 2. 环境能独立启动并稳定复现 | `verifier/global-setup.mts` 自动完成端口断言→重建数据库→迁移→播种→构建产物检查→起服务→健康探活；`verifier/run.sh` 一键复跑，台账可重复执行（见 EVIDENCE.md 双轮台账） |
| 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查 | 判分期望值全部由 oracle 从数据库全量读出后独立推导（不复用被测实现）；`07-regression` 组覆盖旧路径兼容与端到端购票回归 |
| 4. 不完整实现与规避测试不通过；不同正确实现均通过 | 基线 23 红 5 绿；`evade-1/2/3` 分别恰红 {b2}、{l1,l2,l4}、{h1,r1}；`solution-ref` 与 `alt-ref` 均 28/28（锁座机制与断点机制均不同） |
| 5. 附来源与授权说明 | SOURCES.md |

## 二、题目场景

cinemaseat 是一个影院选座购票应用（Next.js 15 App Router + React 19 + TypeScript 5 + PostgreSQL 17）。
基线是「桌面速成版」：固定宽座位图、客户端 useEffect 渲染座位、无触控手势、无键盘可达、
锁座无并发防线、无 `/show/[id]/seat` 深链。交付目标是把它改造成合格的跨端全栈应用：

1. **断点布局（b1–b5）**：390 / 768 / 1440 三宽下页面与座位图容器不横向滚动、座位完整可见、
   命中区 ≥32px、页头按宽折叠、结账按钮始终在视口内。
2. **触控手势（t1–t4）**：双指捏合缩放不误选、单击选座（aria-pressed）、长按 ≥500ms 弹座位信息、
   单指纵向滑动只滚动页面不选座不缩放。
3. **并发锁座（l1–l5）**：`seat_locks` 台账（UNIQUE(show_id, seat_id)）＋ TTL 120s；
   同座并发恰一成功一 409、失败含座号、过期可重抢、重复锁拒绝、不同座并发都成功。
4. **SSR 与水合（h1–h5）**：首屏 HTML 含全部座位节点、深链刷新 200、客户端导航标记、
   水合无 mismatch、场次时间 SSR 与客户端一致（东八区纯算术）。
5. **路由与数据（r1–r4）**：深链 `/show/21/seat` 200、坏 id 404、列表分页与 oracle 次序一致、
   故障接缝（`POST /api/faults/seats`）下 503→重试界面→恢复。
6. **无障碍键盘（k1–k3）**：Tab 可达座位图（roving tabindex）、方向键移动＋Space 选座、边界不丢焦点。
7. **回归（g1–g2）**：旧路径 `/show/21` 宽容兼容、show 26 端到端购票链路（选座→结账→确认→支付桩）。

## 三、环境与数据

- Node 22 / npm 10；PostgreSQL 17（本地 5433）；服务端口 8202。
- SEED=20261227：3 影院 / 12 厅 / 60 场次 / 1200 座；show 21 =「沙丘档案」20 座 5 列（判分主战场），
  show 26 =「极光计划」24 座 6 列（回归链路）。
- seed 幂等（重跑先 TRUNCATE），结束打印 `fingerprint_sha256` 摘要，期望值见 EVIDENCE.md。
- 深链样例：`/show/21/seat`。

## 四、分支拓扑

| 分支 | 内容 | 台账结果 |
|---|---|---|
| `main` | 基线（带定向缺陷）＋ verifier ＋ seed ＋ 文档/补丁/证据 | 23 红 5 绿 |
| `solution-ref` | 参考解：RSC 首屏＋Pointer 手势＋roving tabindex＋ON CONFLICT 锁座台账 | 28/28 |
| `alt-ref` | 第二正确实现：事务内 SELECT FOR UPDATE 悲观锁＋容器查询断点 | 28/28 |
| `evade-1` | 规避：固定 780px 座位图＋scale 缩放塞窄屏 | 恰红 {b2} |
| `evade-2` | 规避：锁座台账无条件接管（服务端无并发防线） | 恰红 {l1,l2,l4} |
| `evade-3` | 规避：座位图延迟到客户端挂载后渲染 | 恰红 {h1,r1} |

判分资产（`verifier/`、`scripts/`、共享 `lib/`、`vitest.config.ts`）六分支逐字节一致（blob 哈希核对）。
五份补丁在 `solution/feature.patch`、`alt/feature.patch`、`evidence/evasion/evade-{1,2,3}.patch`，
均为 `git diff main <branch>` 口径，已验证 main 上 `git apply --check` 通过、应用后与目标分支树逐字节一致。

## 五、偏差声明（与投标提案的差异，如实记录）

1. **路由组基线实测 2 红 2 绿**（提案预估 4 红）：r2（坏 id 404）与 r3（分页）恰被基线既有实现满足。
   红绿锚定以实测台账为准（evidence/raw/baseline-ledger-final.txt）。
2. **evade-3 恰红集实为 {h1, r1}**（早先推演含 h5）：座位图延迟渲染不影响 `show-start` 节点
   （仍由 RSC 渲染），故 h5 保持绿。
3. **evade-1 首版设计失效后重做**：首版仅对座位图加 `transform: scale()`，实测 28/28 全绿——
   缩放会同步收缩浏览器的溢出计算（scrollWidth 按视觉边界），且 `.seatmap-viewport` 的
   `overflow-x: hidden` 会裁剪内部溢出，b1 被双重绕过。重做为「固定 56px 列＋外层等比缩放」：
   390 宽下座位实际 28px＜32px 命中区下限，恰红 b2。该发现已回写判分器认知（b1 单独不足以
   拦截缩放规避，b2 是命中区下限的兜底闸）。