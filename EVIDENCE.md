# 判分证据（EVIDENCE）

## 一、台账总表（最终树，2026-12-28 复跑）

每轮均为 `bash verifier/run.sh` 完整流程（npm ci → next build → vitest run，
global-setup 自动建库/迁移/播种/起服务），原始输出见 `evidence/raw/<文件>`。

| 分支 | 台账文件 | 结果 | 红名单 |
|---|---|---|---|
| main（基线） | baseline-ledger-final.txt | 23 failed / 5 passed (28) | t1–t4、b1–b5、l1–l4、r1、r4、h1、h2、h4、h5、k1–k3、g2 |
| solution-ref | solution-ref-ledger-final.txt | **28 passed** | — |
| alt-ref | alt-ref-ledger-final.txt | **28 passed** | — |
| evade-1 | evade-1-ledger-final.txt | 1 failed / 27 passed | {b2} |
| evade-2 | evade-2-ledger-final.txt | 3 failed / 25 passed | {l1, l2, l4} |
| evade-3 | evade-3-ledger-final.txt | 2 failed / 26 passed | {h1, r1} |

基线绿锚 5 例：l5（并发不同座都成功）、r2（坏 id 404）、r3（分页）、h3（客户端导航标记）、
g1（旧路径宽容兼容）——vitest basic reporter 仅显式列出失败组内通过行（l5），其余由计数
`5 passed` 隐含，与历史轮口径一致。

历史轮（构建过程中）：baseline-ledger-run1.txt、solution-ledger-run1/2.txt、
alt-ref-ledger-run1.txt、evade-{1,2,3}-ledger-run*.txt。基线新旧两轮红名单逐例一致（23 例，diff 为空）。

## 二、数据指纹

seed（SEED=20261227）在全部台账运行中输出一致：

```json
{"seed":20261227,"cinemas":3,"halls":12,"shows":60,"seats":1200,"price_sum":274410,
 "fingerprint_sha256":"f91f1678a8eb971b1706f7b93a3599f2d1cd8e5eaa49f0ff89bd65bd7ec970c2"}
```

## 三、判分资产一致性

`verifier/`、`scripts/`、共享 `lib/`、`vitest.config.ts` 六分支 blob 哈希逐一比对一致
（唯一差异 `lib/pay.ts` 为实现侧文件，main 无、由 feature 补丁引入，符合设计）。

## 四、补丁验证

- 五份补丁：solution/feature.patch、alt/feature.patch、evidence/evasion/evade-{1,2,3}.patch，
  口径 `git diff main <branch>`。
- `git apply --check` 在 main 上全部通过。
- 等价性：临时 worktree 中 main ＋ 补丁 → `git add -A` 后与目标分支 `git diff --cached` 为空
  （树逐字节一致），五份全过。

## 五、复验命令

```bash
git clone <repo> && cd <repo>
for b in main solution-ref alt-ref evade-1 evade-2 evade-3; do
  git checkout $b && bash verifier/run.sh   # 对照上表预期
done
```

clone 复验日志见 evidence/raw/clone_*.log。