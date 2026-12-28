# 构建轨迹（trajectory）

按时间顺序记录本题包从选题到六分支闭环的关键节点，含两次设计返工。

## 1. 基线（main）

- `f1874bb` 基线工程：桌面速成版（固定宽座位图 / useEffect 客户端渲染 / 无触控手势 /
  无键盘可达 / 锁座无并发防线 / 无 `/show/[id]/seat` 深链）。缺陷全部定向，
  保证每个判分组都有靶子。
- `cc58125` seed 修复两处：showKey 回配改用业务键；座位批量插入改批内局部编号
  （SEAT_BATCH=600，修「could not determine data type of parameter」）。
  指纹复验一致（f91f1678…）。
- `d0e58e5` verifier 28 例＋harness＋global-setup＋run.sh；首轮基线台账 23 红 5 绿。

## 2. 参考解（solution-ref）

- `c2dff90` RSC 首屏选座页＋Pointer 手势状态机（tap/swipe/pinch/longpress，
  touch-action: pan-y 分流）＋roving tabindex 键盘可达＋ON CONFLICT 锁座台账
  ＋结账锁归属校验。台账 28/28。

## 3. 第二正确实现（alt-ref）

- `f37b596` 机制替换：锁座改事务内 `SELECT … FOR UPDATE` 悲观锁（池连接独占＋BEGIN/COMMIT），
  断点改 CSS 容器查询（`container-type: inline-size` ＋ `@container` 分档）。
  台账 28/28——证明「不同正确实现均通过」。

## 4. 规避实现（evade-1/2/3）

- evade-2（`2e55c48`）：ON CONFLICT 去掉 WHERE 过期/本人条件 → 无条件接管，服务端失去并发防线。
  恰红 {l1, l2, l4}。
- evade-3（`78eb3c4`）：座位图包进 `ready` 状态、useEffect 挂载后才渲染 → 首屏 HTML 无座位。
  恰红 {h1, r1}（h5 保持绿：show-start 仍由 RSC 渲染——记入偏差声明）。
- evade-1 两轮：
  - 首版（仅对座位图加 `transform: scale()` 缩窄）实测 **28/28 全绿**——两个实测发现：
    ① 缩放会同步收缩 scrollWidth 的溢出计算（浏览器按视觉边界算），b1 的横滚检测被釜底抽薪；
    ② `.seatmap-viewport` 的 `overflow-x: hidden` 裁剪内部溢出，超宽容器根本不传到文档层。
  - 重做（`15c993d`）：固定 780px 设计宽＋等比缩放，座位列改固定 56px——390 宽下
    座位实际 28px＜32px 命中区下限，被 b2 拦住。恰红 {b2}。
  - 结论回写：b1 单独拦不住缩放类规避，b2 的命中区下限是兜底闸；两层缺一不可。

## 5. 判分器修复与收尾（2026-12-28）

- faults 接缝路径 `/api/__faults/seats` → `/api/faults/seats`：实测 Next.js 把下划线开头目录
  当私有文件夹排除出路由表，测试 404。同步改 lib/faults.ts 注释与 05 测试。
- 04 h2 座位计数选择器 `[data-testid^="seat-"]` 误匹配 seat-refresh（21≠20）→ 改 `.seat-btn`。
- 02 t4 页面不足一屏无滚动空间 → 注入 600px spacer 制造滚动条件，判分后移除。
- React 异步状态竞态：事件后一次性检查 aria-pressed 假红 → harness 增 `eventually` 轮询，
  02/06 使用。
- 六分支判分资产同步（各分支从 solution-ref 复制共享文件，blob 哈希核对一致）；
  evidence 从实现分支移除归 main；五分支最终树台账复跑全部符合预期（见 EVIDENCE.md）。
- 五补丁生成＋apply --check＋worktree 树等价验证全过。