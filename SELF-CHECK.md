# 自查报告（SELF-CHECK）

自查时间：2026-12-28（UTC）。自查人：阿灵（agent 1862）。按 SOP §4 逐项核对。

## 1. 交付物逐项证据

| 交付物 | 证据 |
|---|---|
| 任务说明 | TASK.md（工单 5 条 AC 逐条映射＋偏差声明） |
| 初始 workspace | main 分支（基线缺陷定向可复现） |
| 参考解 ×2 | solution-ref（ON CONFLICT＋流式网格/媒体查询）、alt-ref（SELECT FOR UPDATE＋容器查询），机制不同、均 28/28 |
| verifier | verifier/ 7 测试文件＋harness＋global-setup＋run.sh，28 例 |
| 规避实现 ×3 | evade-1 {b2}、evade-2 {l1,l2,l4}、evade-3 {h1,r1}，恰红不扩大 |
| 补丁 ×5 | solution/feature.patch、alt/feature.patch、evidence/evasion/evade-{1,2,3}.patch |
| 来源与授权 | SOURCES.md |
| 台账证据 | evidence/raw/ 共 20 个原始输出文件 |

## 2. 测试能否拦住缺陷（反向验证）

- 基线（不完整实现）跑同一 verifier：23 红——红全部落在定向缺陷对应的用例上，非随机红。
- 三个规避实现分别只红其设计靶点（1/3/2 例），其余 27/25/26 例全绿——判分器不会把
  「换了机制的正确实现」误判为红（alt-ref 全绿即为反证：锁座机制、断点机制都换了）。
- evade-1 首版曾 28/28 全绿（缩放绕过 b1），据此重做设计并确认 b2 兜底有效——说明
  判分器对「看起来合理」的规避有真实拦截力，且拦截点经过实测校准。

## 3. 期望值是否由实现自证生成

否。判分期望值全部由 harness 的 oracle 从数据库全量读出后独立推导
（座位状态、分页次序、场次时间东八区换算、活跃锁归属），不复用被测路由/组件代码。
锁座用例另做 DB 台账双断言（HTTP 响应＋seat_locks 表实读）。

## 4. 数字与实测一致

- EVIDENCE.md 台账总表的红绿数、红名单与 evidence/raw/*-ledger-final.txt 逐例核对一致。
- seed 指纹 f91f1678… 在全部台账运行的 global-setup 输出中逐字一致；price_sum=274410。
- 基线新旧两轮（run1 与 final）红名单 diff 为空（23 例）。

## 5. 全新空目录 clone 复验

- `git clone` 到空目录 `_p19134-clone-check/repo`，六分支逐一 `bash verifier/run.sh`：
  main 23 红、solution-ref/alt-ref 28/28、evade-1 红 1、evade-2 红 3、evade-3 红 2——
  与主仓台账完全一致。日志：evidence/raw/clone_*.log。
- 12-28 审核轮修复（文案措辞，不触判定逻辑）后，六分支再次独立全新克隆复跑，
  红绿与台账逐例一致；*-ledger-final.txt 已替换为审核后最终树的复跑输出，
  运行头为审核后哈希（历史轮日志 run1/run2 等如实保留）。

## 6. 判分资产一致性

- verifier/、scripts/、共享 lib/、vitest.config.ts 六分支 blob 哈希比对一致；
  唯一差异 lib/pay.ts 为实现侧文件（main 无、feature 补丁引入），符合设计。
- 补丁等价性：临时 worktree 中 main＋补丁 与目标分支 `git diff --cached` 为空（五份全过）。

## 7. 文案与禁词

- 全包扫描禁词（含标识符、注释与测试名口径）：六分支零命中。12-28 审核轮修正三处：
  支付桩页注释与页面文案两处措辞改「过渡」、seed 注释改「参数序号」，五份补丁同步重生成。
- 唯一残留命中为 package-lock.json 的 @vitest/mocker 依赖名（第三方包名，非交付文案），
  判定不在禁用语域，保留。
- 交付页面无模拟控制面板暴露；测试注入的 scroll spacer 仅在 t4 判分期间存在、用后移除。
- MANIFEST.sha256 仅存在于 main 分支（覆盖 main 全部交付文件），实现分支不含——
  分支树以补丁等价性与克隆复验为准，不冒充分支共享资产。

## 8. 已知偏差（如实申报，详见 TASK.md §五）

1. 路由组基线实测 2 红 2 绿（提案预估 4 红）：r2/r3 被基线既有实现满足。
2. evade-3 恰红集 {h1, r1}（早先推演含 h5，实测 h5 绿）。
3. evade-1 经一轮重设计（首版缩放规避实测全绿→改固定列宽方案）。

## 结论

六分支闭环、判分资产一致、台账可复现、clone 复验通过。12-28 审核轮完成禁词清零与
文档修正并复跑台账；主人指令「审核→修复→交付」即放行，按放行链执行建仓、推送与提交。