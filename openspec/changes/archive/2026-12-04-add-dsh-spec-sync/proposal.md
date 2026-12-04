# Proposal

## Why

Context0 知识库 `skills-market`（kb_id=30）与 `skills-market` 仓库的实际内容已经漂移：库内 115 篇文档中，83 篇 `openspec/specs/**` 有 **34 篇内容与仓库当前内容不一致**（其中 32 篇能在 git 历史里找到对应旧版本），另有 **10 篇 spec 从未入库**。人工上传无法持续纠正这类偏差，而库内 `content_hash` 恰为文件原始字节的 sha256（已实测：49 篇逐字节匹配、32 篇匹配历史版本），使「按内容哈希做无状态差集同步」成为可行且幂等的方案。

现有能力都不覆盖这条链路：DSH 没有「仓库 → 知识库」的同步工具；ctxdb0 提供检索与文档管理，但不做按仓库路径的差集判定；此前设想的 GitLab CI 方案需要新建仓库、runner 与流水线变量，成本高于收益。因此把同步做成一个 DSH 插件：既能作为工具被会话调用，也能在设置页配置与执行，还能由宿主内定时补偿式触发。

## What Changes

- 新增插件 `plugins/dsh-spec-sync`（包名 `@lyhx/dsh-spec-sync`），提供工具 `spec_sync`。
- 从**远端 GitLab** 读取文件（不要求本地 clone），默认只同步 `openspec/specs/**/*.md`、默认 `ref=master`，每个项目可改 ref 与追加目录；`changes/**` 与 `archive/**` 恒排除。
- 以 `external_id`（仓库相对路径）+ 服务端 `content_hash` 做**无状态**差集判定：缺失补传、内容不一致覆盖、一致跳过；不写游标、不依赖上次提交。
- 默认 **dry-run**，仅显式执行才写库；**不删除任何文档**，服务端多出的条目只报告为 `remote-only`。
- 新增可视化配置：设置页与侧边栏入口（座位 `sidebar.panellist` / `main` / `settings.section`），可编辑项目列表、ref、额外目录、kb_id 与 Endpoint，并可**填入** GitLab Token 与 Context0 Key（只写不回显，落 `$DSH_HOME/dsh-spec-sync/credentials.json`，权限 0600）。
- 页面可发起试运行与执行（异步任务 + 进度轮询），报告与工具输出共用同一实现。
- 宿主内定时：默认关闭，启用后按「距上次成功超过 N 小时即补跑」的补偿模式触发；不做系统级定时器。
- 同一份实现可供工具、页面、CLI 三个入口使用。

## Capabilities

### New Capabilities
- `spec-sync`: 从远端 GitLab 读取规格文档并与 Context0 知识库做基于内容哈希的无状态差集同步，包含范围过滤、幂等判定、凭据解析、默认 dry-run 与不删除语义。
- `spec-sync-console`: 插件自带的可视化控制面，包含设置页与侧边栏入口、项目与凭据的编辑、连接自检，以及在页面内发起试运行/执行并观察异步进度。
- `spec-sync-schedule`: 宿主内的补偿式定时触发，包含开关、间隔、上次执行记录与保存后回读。

### Modified Capabilities
（无。本仓库当前没有既有主规格。）

## Impact

- 新增 `plugins/dsh-spec-sync/`：`index.js`（宿主接线：工具、路由、定时）、`client.js`（设置页/侧边栏）、`lib/`（纯逻辑：paths / plan / report / config）、`io.js`（唯一 I/O 层）、`bin/cli.js`（外部调用）、测试、locale、图标与文档。
- 新增运行时依赖：`peerDependencies` 为 `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/cordis-plugin-timer`；**不引入第三方运行时依赖**。
- 对外部系统的读写：GitLab 只读 API（tree / files raw）、Context0 读写 API（documents 列表与 upload）。不触碰现有插件的代码与 profile 配置。
- 密钥落盘：`$DSH_HOME/dsh-spec-sync/credentials.json`（0600，不在 git 工作区内）；日志需脱敏。
- 与既有插件无命名冲突；侧边栏入口与 `dsh-prime-memory` 的「记忆库」并列，座位相同、互不覆盖。

## 非目标

- 不自动删除知识库文档（删除只按 doc_id 手动执行）。
- 不做项目自动发现（只认 `projects.json` 白名单）。
- 不支持 master/main 以外的分支自动识别（需显式配置 ref）。
- 不上传 `openspec/changes/**` 与 `archive/**`。
- 不做系统级定时器（launchd）；宿主未运行即不执行、不补历史。
- 页面不支持 cron 表达式，也不做密钥回显。