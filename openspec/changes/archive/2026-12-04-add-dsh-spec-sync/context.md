# Context

本文件记录 `add-dsh-spec-sync` 在 artifacts 之外的讨论结论与执行上下文，供审查与实施阶段复用。需求定义见 `proposal.md` / `design.md` / `tasks.md` 与 delta spec，此处不重复。

## 执行上下文

- 隔离方式：`none`（留在当前分支 `main`）；来源分支 `main`；无开发分支、无 worktree（无需自动清理）。
- 测试模式：`normal`（来源：`~/.dsh/lyx/config.toml` 的 `[host].testMode`，无项目覆盖）。
- 执行模式：`full-auto`（本回合内有效）。
- 拆分确认结论：**未拆分（单一范围）**。判定理由：交付物是一个可安装插件，控制面（F/G）与定时（H）都建立在同一 `io.js` 与 `spec_sync` 之上（E10 要求四入口共用一份实现）；拆开会形成「UI 配置另一个 change 的产物」的跨 change 依赖，并带来同名 `### Requirement:` 静默覆盖风险。

## 方案自审

- **What Change 1–8 正向闭环**：1↔tasks 1.1–1.5、4.1–4.2；2↔2.1/3.1/3.5；3↔2.2/3.2/3.5；4↔3.5/4.1；5↔5.1–5.4；6↔5.2/5.3；7↔6.1–6.2；8↔3.5 与 4/5/6/7 各入口任务。全部命中，无断链。
- **反向闭环**：1.x–8.x 均可溯源至 What Change 或测试/验收义务；仅末尾 `## Workflow follow-up` 为非跟踪参考项，不属任务。
- **波及**：无 Modified Capability（本仓库当前无既有主规格），基线比对段不适用。**并行冲突**：仓库内当前仅本 change，`### Requirement:` 交集为空。
- **通用业务维度**：权限——控制面路由做 `connection.requestRejection`（5.1）、凭据不回显（5.2）、座位不可用降级（5.4）；失败路径——单文件失败隔离与退避（3.3）、未知 job 与缺凭据可读错误（4.2/5.2）；并发——并发池上限 4（3.3）、同项目互斥（5.2）、定时与手动互斥（6.1）；兼容迁移——纯新增插件、无数据迁移，回滚为停用插件。
- **实施就绪**：每条 task 均带文件路径与可运行验证命令；自审发现并已补齐 1 处机械断链——tasks 5.3 原缺「执行前二次确认」，已补入并加验证条件。
- **自审后校验**：`openspec validate --changes add-dsh-spec-sync` 通过（1 passed / 0 failed）。

## 关键决策与理由（artifacts 之外）

- **无状态判定**：实测 `content_hash` = 文件原始字节 SHA-256（83 篇中 49 篇逐字节匹配、32 篇匹配历史版本），故放弃「记录上次提交」的游标方案；改换机器后无需回退全量。
- **保留无状态，但保留一份调度状态**：`state.json` 只存 `lastSuccessAt` 与最近结果，服务于定时与控制面展示，不参与同步判定——这是刻意的边界，避免「状态文件变成第二个真相」。
- **跨会话记忆的取舍**：本次未开启 ctxdb0 的会话采集（`capture off`），因此「换个会话还记得讨论过程」不可用；仅知识库检索可用。若后续需要会话续接，须显式开启采集。
- **凭据落盘的必要性**：DSH 由 GUI 启动、不继承 shell 环境变量，因此「只允许环境变量」在实践中不可行；改为三级解析 + 0600 文件 + 只写不回显。

## 范围边界（已确认不做）

见 `proposal.md` - 非目标：不自动删、不自动发现项目、不识别其他分支、不传 changes/archive、不做系统级定时器、不支持 cron 表达式、不回显密钥。

## 已知坑

- 座位 `sidebar.panellist` 不是保证存在，`dsh-prime-memory` 用 3 秒探测后降级——必须照做，否则侧边栏缺失会连带页面也注册不上。
- 本轮试运行预期值（新增 10 / 更新 34 / 未变 49 / 远端多出 0）来自 2026-12-04 对 `skills-market` 的实测对账，可作为「实现是否真的读到了正确内容」的判据；差异即说明路径过滤或哈希口径有偏，此时应停止写入。
- 服务端 `content_hash` 语义若被改动，判定会退化为「每轮全量上传」；必须靠执行后回读校验兜底，不能只看上传返回成功。

## 审查记录

- **review-plan：3 轮，终止类型 `normal`（正常清零）**
  - 第 1 轮：2 Critical / 6 Warning / 2 Info（2 Critical 修复；1 条「可自动修=是」Warning 修复；4 条「不可自动修 + 影响落地=是」曾转人工，用户采纳 5 项口径后继续）。
  - 第 2 轮：1 Critical / 1 Warning / 3 Info（均为单点机械改动）。
  - 第 3 轮：0 Critical / 0 Warning / 0 Info，判定「正常清零」。
  - 基线 `6eece33`；每轮修复后 `openspec validate --changes add-dsh-spec-sync` 均通过（1 passed / 0 failed）。
- **review-code：3 轮，终止类型 `normal`（正常清零）**
  - 第 1 轮：0 Critical / 9 Warning / 3 Info（3 条「不可自动修 + 影响落地=是」曾转人工，用户选择「全部修掉」）。
  - 第 2 轮：2 Critical / 1 Warning / 1 Info —— 两条 Critical 都是第 1 轮修复引入的回归：CLI 的 `takeValue` 闭包取不到循环变量、工具包装器重建 job 时丢了 `ref` 覆盖。
  - 第 3 轮：0 Critical / 0 Warning / 1 Info，判定「正常清零」；剩余 Info 为 CLI 直跑判定对符号链接的边界观察，不阻塞。
  - 基线 `591e2aa`；每轮自跑 `node --test`（最终 98 passed / 0 failed）、`node --check` 全入口、`openspec validate` 均通过。

## 实施说明

实现结构（与 design 的分层一致）：

- `lib/`：`paths`（匹配与 external_id）、`plan`（四分类）、`report`（摘要/明细/脱敏）、`config`（归一校验）、`api`（控制面纯面）、`tool`（工具主体）、`schedule`（定时判定）、`seats`（座位名与降级守卫）。零 I/O。
- `io.js`：GitLab（tree/raw、x-next-page 分页）、Context0（documents 分页、multipart 上传）、并发池、退避重试、凭据三级、日志落盘、state/schedule 文件读写、`syncProject` 编排与回读校验。
- `index.js`：只做接线（工具、前缀路由、定时 tick、job 表）。
- `client.js`：三个座位（`settings.section` / `sidebar.panellist` / `main`），侧边栏与主区域注册各自 try/catch 降级。
- `bin/cli.js`：`--project/--ref/--apply/--json/--help`。

实施中的裁决：

- **匹配口径单一化**：`io.js` 起初重复实现了一份 glob→regex，与 `lib/paths.js` 分叉；已改为直接复用 `inScope`，让「校验能过」与「运行时匹配」用同一个函数（D9 的要求）。
- **工具主体外提**：工具逻辑抽到 `lib/tool.js` 并由 `index.js` 调用，使 `apply:false` 默认、未知/停用项目、并发跳过这些行为可被 `node --test` 直接覆盖，而不是埋在宿主接线里。
- **定时载体**：`cordis-plugin-timer` 的服务 API 形状未在本机确认，因此实现上用「`ctx.get("timer")` 探测 + Node `setInterval`（`unref`）」，探测不到即禁用并告警；`peerDependencies` 仍按 D7 声明该包。若后续确认其服务接口，可只替换 tick 的注册方式，不影响判定逻辑（`lib/schedule.js` 已与宿主解耦）。
- **座位降级**：座位名收敛到 `lib/seats.js`，`tests/seats.test.mjs` 额外做一次「`client.js` 是否引用了全部座位」的漂移检查。

已知偏差（如实记录）：

- `@deepseek-ai/dsh-tools` 在本仓库无法解析（仓库不安装 `node_modules`，与既有插件一致），**index 层无法本地单测**；`index.js` / `client.js` / `io.js` / `bin/cli.js` 仅通过 `node --check`。
- tasks 8.2–8.4 需要「安装到 profile + 提供 GitLab token + 重启宿主」，由用户执行；本阶段未勾选，也未以任何方式代替其结论。

实施验证证据：

- `node --test tests/*.test.mjs`：**91 passed / 0 failed**（覆盖 lib 全部纯逻辑与 io 的注入式 I/O）。
- `node --check` 全部入口与 lib：通过。
- `node bin/cli.js --help`：退出码 0，打印用法。
- `grep -rn "fetch(\|node:fs" lib/`：无输出（`lib/` 保持零 I/O）。
### 审查后修复（review-code 3 轮）

- 字节复用：`syncProject` 建 `bytesByPath`，上传与回读重试优先复用已取内容，`readRaw` 仅兜底（apply 轮 raw 请求不再翻倍）。
- 互斥统一：抽出 `beginJob`/`executeJob`，工具与控制面都走同一条路径，因此工具执行也占项目互斥槽并进 job 表；CLI 属进程外，改为在三处文档显式声明边界，不加锁。
- 进度：`syncProject` 增加 `onProgress({phase, processed, total})`，job 与页面实时显示。
- 座位降级：`lib/seats.js` 收缩为常量（删掉无调用方的守卫），`client.js` 的 `seatGuard` 在运行时注册失败即 `console.warn` + 页面标注。
- 其它：`exclude` 与 `include` 同口径校验；`MAX_FINISHED_JOBS=20` 清理终结任务；`DEFAULT_SCHEDULE` 单一来源；README 去掉不存在的 `--all`；CLI 选项取值缺值即报错（并导出 `parseArgs` 以覆盖回归）。
- 审查新发现并修复的两处回归：CLI `takeValue` 闭包作用域错误（会抛 `index is not defined`）、工具包装器丢弃 `ref` 覆盖（会把 master 内容当 main 写入）。
