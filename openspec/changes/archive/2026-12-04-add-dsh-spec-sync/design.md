# Design

## Context

参见 `proposal.md` - Why。影响实现的既有约束：

- 本仓库插件规范（`AGENTS.md`）：一个插件一个浅目录，包名 `@lyhx/*`，需 `dsh.bundle.patch` 与 `dsh.manifestVersion`，纯逻辑入 `lib/` 不碰宿主服务与 I/O，宿主接线只写 `index.js`，测试用 `node --test`，宿主能力走 `peerDependencies`。
- 可复用的既有实现：`plugins/dsh-multi-model-verify/` 已有「工具 + 前缀路由 + 自带设置页」的完整形态——`index.js:488` 用 `ctx.inject(["webServer","connection"])` 注册 `ROUTE`，`index.js:495` 起按路径后缀分派方法，`lib/api.js` 存放纯 API 面，`client.js` 用 `window.__ModuleLoader__.load` 注册页面。
- 座位约定来自已安装的 `dsh-prime-memory`：`inject=["slots"]`，座位名 `sidebar.panellist`（侧边栏列表）、`main`（主区域）、`settings.section`（设置页），并有 3 秒座位探测与降级逻辑。
- Context0 实测语义（2026-12-04）：`GET /v1/knowledge/bases/30/documents?page=&size=` 返回 `code:0`、`data.content[]` 带 `external_id` 与 `content_hash`，分页项含 `total_elements`/`total_pages`；上传走 `POST /v1/knowledge/bases/<id>/documents/upload` 的 multipart。
- `content_hash` 语义已实测：等于文件原始字节的 SHA-256（83 篇中 49 篇与当前 HEAD 逐字节匹配，32 篇匹配 git 历史版本）。
- GitLab API：`GET /projects/:id/repository/tree?ref=&recursive=true&per_page=100`（分页靠 `x-next-page` 头）、`GET /projects/:id/repository/files/<urlencoded path>/raw?ref=`。

## Goals / Non-Goals

**Goals:**

- 一份同步实现被四个入口复用：工具、控制面路由、宿主内定时、外部 CLI。
- 判定完全无状态：不产生「同步游标」这类需要维护与回滚的数据。
- 默认安全：默认只读、默认不删、凭据不回显。

**Non-Goals:**

- 不做系统级定时器（launchd）。
- 不为「同步」引入第三方运行时依赖（含 tar 解析）。
- 不做多租户；跨项目可并行，仅**同一项目**内互斥。

## Decisions

### D1. 用内容哈希做无状态判定，不用 compare API 游标

以 `external_id`（仓库相对路径）+ 文件原始字节 SHA-256 对照服务端 `content_hash` 决定新增/覆盖/跳过。

备选：GitLab compare API（`from=上次提交`）算增量。否决理由——需要持久化「上次同步到的提交」，一旦重建（换机器、重置、新增项目）就必须全量回退；且把同步正确性绑定在提交拓扑上，而目标（知识库内容一致）只与文件内容有关。哈希方案下「本地无状态、服务端即账本」，重跑天然幂等。

### D2. 逐文件取 raw，不用整仓 archive

用 `tree?recursive=true` 拿清单，再对每个文件发 `files/<path>/raw`。

备选：`archive.tar.gz` 一次取全仓。否决理由：一次请求确实更省，但要在无三方依赖前提下自写 tar.gz 解析（gz 解压可用内置 zlib，tar 头解析需自行实现），复杂度与出错面明显高于收益。按 skills-market 规模（默认范围约 93 个文件；若追加 `docs/**` 则约 125 个）逐文件取，配合并发 4 与退避重试已可接受。留作后续优化点，不在本次实现。

### D3. `lib/` 纯逻辑 + `io.js` 唯一 I/O 层 + 四入口

- `lib/paths.js`：路径过滤（include/exclude）、`external_id`、`folder_path`、Markdown 扩展名约束。
- `lib/plan.js`：输入「远端文件哈希表 + 服务端文档哈希表」，输出 `add / update / unchanged / remoteOnly` 四分类。纯函数。
- `lib/report.js`：把分类结果格式化为摘要文本与 JSON Lines 明细。纯函数。
- `lib/config.js`：`projects.json` 与凭据的校验、归一、默认值补齐。纯函数。
- `io.js`：GitLab 与 Context0 的 HTTP 调用、并发池、退避重试、日志脱敏、凭据三级解析。可注入 `fetch` 以便测试。
- 入口：`index.js`（工具 + 路由 + 定时）、`bin/cli.js`（外部定时器调用）。

否决「逻辑直接写在 `index.js`」：那样 CLI 无法复用、`lib/` 无测试对象，直接违反仓库规范。

### D4. 控制面用自带页面 + 前缀路由，挂三个座位

沿用 `dsh-multi-model-verify` 的路由形态（POST-only、路径后缀分派、`connection.requestRejection` 鉴权），页面用 `client.js` 注册；为保证「侧边栏入口」存在，客户端再贡献 `sidebar.panellist`（入口按钮）、`main`（页面主体）、`settings.section`（设置页分区）三个座位。

座位缺失（宿主未提供或探测超时 3s）时降级：不注册侧边栏项，`settings.section` 与工具照常，写一条告警日志。否决「只用 `settings.section`」：用户要求侧边栏入口。否决「页面自建新路由/独立窗口」：会绕过宿主导航，且无必要。

### D5. 凭据三级解析，只写不回显

顺序：插件凭据文件 `$DSH_HOME/dsh-spec-sync/credentials.json` → 环境变量（`SPEC_SYNC_GITLAB_TOKEN` / `SPEC_SYNC_CONTEXT0_KEY`）→ 宿主凭据服务（若可用）。

文件写入后 `chmod 0600`。读取接口只返回 `{ gitlabTokenConfigured: boolean, context0KeyConfigured: boolean, endpoint }`。写入接口接受空串表示「保持不变」，显式清除走独立方法。

否决「只允许环境变量」：DSH 由 GUI 启动，不继承 shell 环境，用户无法顺畅设置。否决「把 key 放宿主 settings 表单」：bundle 插入的行不可被 configEditor 寻址，且表单只暴露 `.volatile()` 字段。

### D6. 执行是内存里的异步任务，按项目互斥

`POST run` 生成 `jobId` 并把任务放入进程内 `Map<projectName, job>`；`GET status` 返回 `{ jobId, state: running|succeeded|failed|cancelled, processed, total, report }`。同一项目已有 `running` 任务时返回 409 语义错误。

否决「同步阻塞 HTTP」：默认范围下一轮约 93 次外部请求（追加 `docs/**` 后约 125 次），阻塞式请求会撞网关注/客户端超时，且刷新页面即丢状态。否决「把任务落到外部队列」：本插件无此基础设施，属过度设计。

宿主重启后内存任务消失，页面刷新则靠「按项目名查询当前任务」恢复：`status` 同时接受 `jobId` 与 `project` 两种查询键，按项目名时返回该项目当前 `running` 任务（无则返回 `none`）。这是刷新恢复的**唯一**机制——客户端不持久化 jobId。

### D7. 定时用宿主内 timer 的补偿判定

用宿主 timer 每小时 tick 一次，读 `schedule.json` 与各项目的 `lastSuccessAt`，判定后对**全部已启用项目**各触发一次执行。三条口径明确如下：

- **「成功」的定义**：只有 `apply=true` 且整轮未失败的执行才更新该项目 `lastSuccessAt`。试运行（`apply=false`）**不**更新，因此不会抑制定时；手动、工具、CLI、页面发起的 `apply=true` 执行**都**更新，因为它们同样完成了同步。
- **触发范围**：一次 tick 覆盖全部 `enabled=true` 的项目，互不阻塞；`lastSuccessAt` **按项目分别记录**，不共用一个时间戳。
- **持久化**：定时设置（开关、间隔小时数）存 `$DSH_HOME/dsh-spec-sync/schedule.json`，与 `projects.json` 同级；运行状态（`lastSuccessAt`、最近一次计数）存 `state.json`。二者分离的原因：设置由用户改、状态由程序写，混在一个文件里会让「回读确认」变成对同一文件的读写竞争。

宿主能力 `@deepseek-ai/cordis-plugin-timer` SHALL 在 `peerDependencies` 中声明；插件启动时探测该服务是否可用，不可用则禁用定时并在控制面标注「当前宿主不支持定时」，工具与页面不受影响。

否决 DSH 的 `schedule_*` 工具机制：插件能否编程创建该类任务**未验证**，不作为设计依赖。否决「固定时刻」为默认：宿主常不常驻，固定 03:00 大概率永不触发；补偿式对桌面场景更实际。

同步判定本身无状态；`state.json` 只保存调度所需的 `lastSuccessAt` 与最近一次结果，用于控制面展示。

### D8. `folder_path` 取父目录

上传时 `folder_path` = `external_id` 的父目录（如 `openspec/specs/rbac`），`title` = 文件名去掉扩展名。理由：与控制面里「项目 → 目录 → 文件」的层级一致，便于在 Context0 里按目录浏览；扁平化会让 83 篇全部平铺在同一层。

### D9. 项目启用开关与目录表达式校验

`projects.json` 中每个项目带 `enabled`（默认 `true`）。**关闭语义**：该项目在工具、控制面、定时、命令行四条路径上**全部**跳过——不是只跳定时，也不是只跳执行；关闭的项目不参与任何扫描，也不计入报告计数。理由：一个开关只能表达一件事，若它只影响定时，用户会以为「关了就不同步」而实际仍被手动执行命中。

目录表达式（`include`）的合法性以 `lib/paths.js` 的匹配器能否解析为准：能被匹配器接受即合法，否则视为非法并在保存时拒绝落盘。理由：不引入第二套 glob 语法实现，「校验口径」与「运行口径」必须是同一个函数，否则会出现「能存进去但跑起来匹配不到」。

## Risks / Trade-offs

- [服务端 `content_hash` 语义若变化] → 上传后立刻回读校验；若回读哈希仍不等于本地哈希，则重试一次，仍不一致即报「哈希口径不匹配」并停止本轮写库。**单轮内判定**，不依赖跨轮记忆——「连续两轮都判 update」那种写法需要逐文件持久状态，与 D1 的无状态原则冲突，故不采用。
- [GitLab 限流或瞬时 5xx] → 指数退避重试，重试耗尽计入失败列表，不中断整轮。
- [大文件上传耗时（最大约 86KB）] → 并发上限默认 4；单文件失败只影响自身。
- [座位不可用导致侧边栏无入口] → 降级到设置页并写告警；工具与定时不受影响。
- [宿主重启丢任务状态] → `status` 按项目名查询返回 `none`，页面提示重跑；不伪造完成态。
- [宿主未提供 timer 服务] → 启动探测失败即禁用定时并在控制面标注，其余功能照常。
- [凭据落盘] → 0600、目录在 `$DSH_HOME` 下不在 git 工作区；日志与错误统一脱敏，用错 token 的 401 用例做回归检查。
- [无状态意味着每轮全量拉取内容] → 默认范围下每项目约 93 个文件、每天一轮，成本可接受；若项目数增长再评估 archive 方案。

## Migration Plan

本变更只新增插件，不迁移既有数据。首次启用时建议先试运行：按当前实测，对 skills-market 预期得到「新增 10、更新 34、未变 49、远端多出 0」，与库内现状吻合后再执行写入。回滚方式为停用插件（不影响知识库内容），必要时按 `doc_id` 手动回退个别文档。

## Open Questions

- `docs/**` 是否纳入默认同步目录：当前默认不纳入（属产品口径），配置可加。若纳入，那 32 篇 `docs` 将随之受管。
- 是否增加「命中密钥样式则拒绝上传」的敏感预检：当前未做，属预防性设计。