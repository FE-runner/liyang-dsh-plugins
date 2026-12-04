# Tasks

## 1. 插件骨架与元信息

- [x] 1.1 创建 `plugins/dsh-spec-sync/` 目录与 `package.json`：包名 `@lyhx/dsh-spec-sync`、`type: module`、`exports`（含 `./client`）、`files`、`license`、`repository.directory`、`peerDependencies` 为 `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/cordis-plugin-timer`、`dsh.bundle.patch`、`dsh.manifestVersion`、`dsh.client`（`platform: "web"`、`inject: ["@deepseek-ai/dsh-client-ui-primitives"]`）。验证：`node -e "JSON.parse(require('fs').readFileSync('plugins/dsh-spec-sync/package.json'))"` 通过，`dependencies` 字段不存在，两个 peer 依赖都在。
- [x] 1.2 写 `cordis.patch.yml`：`insert` 一行 `id: dsh-spec-sync`、`name: '@lyhx/dsh-spec-sync'`、`config: {}`。验证：`node -e` 读取后 `@lyhx/dsh-spec-sync` 字符串存在，文件仅含该 insert 条目。
- [x] 1.3 补齐 `locale/zh.json`、`locale/en.json`、`icon.svg`、`assets/icon-180.png`（由 `scripts/render-icon.py` 生成）、`LICENSE`。验证：两个 JSON 可解析、`icon.svg` 与 `assets/icon-180.png` 同时存在。
- [x] 1.4 建立 `README.md`（安装、配置、四入口用法、凭据位置与 0600 说明）与 `docs/DETAIL.md`（数据流与判定逻辑）。验证：两份文件存在且包含「credentials.json」「0600」「dry-run」三个关键词。
- [x] 1.5 `index.js` 顶层导出 `name` 与 `inject = ["tools"]` 的空实现，`client.js` 与 `bin/cli.js` 占位。验证：`node --check index.js && node --check client.js && node --check bin/cli.js` 全部退出码 0。

## 2. 纯逻辑层（`lib/`，零 I/O）

- [x] 2.1 实现 `lib/paths.js`：include/exclude 匹配、`external_id` 生成、`folder_path`（父目录）、仅接受 `.md`。验证：`tests/paths.test.mjs` 覆盖默认仅取 `openspec/specs/**`、追加 `docs/**` 后生效、`changes/**` 与 `archive/**` 恒排除、`folder_path` 等于父目录。
- [x] 2.2 实现 `lib/plan.js`：输入远端 `{path, hash}` 集合与裁剪到本次同步范围后的服务端 `{external_id, content_hash}` 集合，输出 `add/update/unchanged/remoteOnly` 四分类，四类互斥且并集覆盖远端全部文件。验证：`tests/plan.test.mjs` 断言 `add+update+unchanged` 之和等于远端文件数、`remoteOnly` 单列且不计入该和、`remoteOnly` 不含上传候选。
- [x] 2.3 实现 `lib/report.js`：摘要文本（新增/更新/未变/远端多出）与 JSON Lines 明细行生成，且对传入值做脱敏（形如 `ghp_`、`Bearer ` 的片段替换为 `***`）。验证：`tests/report.test.mjs` 断言摘要四数自洽、明细每行可 `JSON.parse`、注入含 token 的字符串后输出中不含该 token。
- [x] 2.4 实现 `lib/config.js`：`projects.json` 读取后的归一与校验（kb_id 正整数、ref 非空、include 为可被 `lib/paths.js` 匹配器解析的字符串数组、`enabled` 布尔且默认 `true`），返回 `{ ok, value | errors }`。验证：`tests/config.test.mjs` 覆盖合法配置通过、kb_id 为字符串时返回错误、空 ref 返回错误、include 含匹配器无法解析的表达式时返回错误、缺省时补 `include=["openspec/specs/**"]`、`ref="master"`、`enabled=true`。

## 3. I/O 层（`io.js`，唯一网络出口）

- [x] 3.1 实现 `createGitLab({ token, fetch })`：`listTree(project, ref)` 按 `x-next-page` 分页拉全，`readRaw(project, path, ref)` 返回原始字节。验证：`tests/io-gitlab.test.mjs` 用注入的假 `fetch` 模拟两页返回，断言合并结果条数正确、请求 URL 含正确 `ref`。
- [x] 3.2 实现 `createContext0({ endpoint, key, fetch })`：`listDocuments(kbId)` 按 `page/size` 拉全并校验 `code === 0`（返回全量，范围裁剪交给 `lib/paths.js` 后再进 `plan`），`upload(kbId, { externalId, folderPath, title, bytes })` 以 multipart 提交。验证：`tests/io-context0.test.mjs` 用假 `fetch` 断言分页拉全、`code!=0` 时抛错、multipart 内含 `external_id` 与 `folder_path` 字段。
- [x] 3.3 在 `io.js` 内实现并发池（默认 4）与退避重试（限流/5xx），单文件失败收集到失败列表。验证：`tests/io-retry.test.mjs` 断言并发峰值不超过 4、首次 429 后重试成功、持续失败只进失败列表不抛出。
- [x] 3.4 实现凭据解析：`resolveCredentials()` 依次读插件凭据文件 → 环境变量 → 宿主凭据服务，返回 `{ gitlabToken, context0Key, endpoint, source }`；文件写入用 `mode 0o600`。验证：`tests/io-credentials.test.mjs` 断言三级优先级、三级皆空时抛「未配置凭据」、写入后 `stat.mode & 0o777 === 0o600`。
- [x] 3.5 实现 `syncProject({ project, apply })`：串联 tree → raw → plan → （apply 时）upload → 回读校验 → report，导出结构化结果供四入口复用。验证：`tests/io-sync.test.mjs` 以假 fetch 断言 `apply=false` 时零 upload 调用、`apply=true` 只对 add/update 调 upload、回读哈希不一致时整体标记失败。

- [x] 3.6 在 `io.js` 实现运行明细落盘：把 `lib/report.js` 产出的 JSON Lines 写入 `$DSH_HOME/dsh-spec-sync/logs/<时间戳>.jsonl`，写入前先创建目录。验证：`tests/io-log.test.mjs` 用临时目录断言文件已生成、逐行可 `JSON.parse`、且内容不含凭据明文。

## 4. 工具入口

- [x] 4.1 在 `index.js` 用 `defineTool` 注册 `spec_sync`，参数 `{ project?: string, apply?: boolean, ref?: string }`，默认 `apply=false`，返回摘要文本（含四类计数）。验证：`tests/tool.test.mjs` 以假依赖断言默认不写库、未知项目名返回错误文本、执行路径返回四类计数。
- [x] 4.2 工具错误路径：缺凭据、未知项目、运行中重复提交，均返回可读错误而非抛栈。验证：同一测试文件断言三种错误文案存在且不含堆栈。

## 5. 控制面路由与页面

- [x] 5.1 在 `index.js` 用 `ctx.inject(["webServer","connection"])` 注册 `ROUTE = "/dsh-spec-sync/api"`，按路径后缀分派 `get/set/test/run/status/clearCredential`，POST-only 且做 `connection.requestRejection` 校验；`status` 同时接受 `jobId` 与 `project` 两种查询键（按项目名返回该项目当前运行中任务，无则返回 `none`）。验证：`tests/api.test.mjs`（对 `lib/api.js` 纯面）断言 `get` 不返回凭据明文、`set` 校验失败不落盘、按未知 `jobId` 与按无运行项目的 `project` 查询都返回 `none`、按运行中项目名能查到同一任务。
- [x] 5.2 实现 `lib/api.js` 纯 API 面（操作 get/set/test/run/status/clearCredential），I/O 通过注入。验证：同 5.1 的测试文件全部通过。
- [x] 5.3 `client.js` 注册控制面组件（项目表格含启用开关、凭据输入、连接自检、执行与进度、定时设置），支持 `locale` 文案；发起执行前需一次显式二次确认，运行中再次提交时展示「已在执行」提示；保存非法 kb_id 或无法解析的目录表达式时就地显示校验错误；页面加载时按项目名查询并恢复运行中任务；宿主未提供 timer 时在定时区标注「当前宿主不支持定时」。验证：`node --check client.js` 通过，源码中出现 `sidebar.panellist`、`main`、`settings.section` 三个座位常量与二次确认分支，并存在按项目名 status 查询的调用。
- [x] 5.4 实现座位降级：三个座位统一走 `seatGuard`，注册失败即降级、`console.warn` 告警、页面标注降级项，`settings.section` 与工具照常。验证：`tests/seats.test.mjs` 断言 `client.js` 除守卫内部外无裸 `inject`、每个座位都经 `seatGuard`、且页面含降级提示。

## 6. 定时

- [x] 6.1 在 `index.js` 用宿主 timer 每小时 tick，对每个 `enabled=true` 的项目按各自的 `lastSuccessAt` 判定，满足「距上次成功超过配置小时数且该项目无运行中任务」时触发一次 `apply=true` 执行；`apply=false` 的试运行不更新 `lastSuccessAt`；开关关闭时不触发。验证：`tests/schedule.test.mjs` 注入可控时钟，断言六种情形（未到间隔/超间隔/关闭/运行中/仅试运行过/多项目不同时间）各自行为正确。
- [x] 6.2 状态与设置的读写：定时设置（开关、间隔小时数）写 `$DSH_HOME/dsh-spec-sync/schedule.json`；执行结果按项目写 `state.json`（每个项目各自的 `lastSuccessAt` 与最近一次四类计数）。保存定时设置后回读并与保存值比对确认。验证：同一测试断言两个文件互不混写、重启后重新加载得到相同值、保存值与回读值不一致时报告失败。
- [x] 6.3 启动时探测宿主 timer 服务：不可用则禁用定时并记录告警，控制面据此展示「当前宿主不支持定时」；工具与页面不受影响。验证：`tests/schedule.test.mjs` 注入缺失 timer 的上下文，断言插件正常装载、定时被禁用、告警被记录、工具仍可调用。

## 7. CLI 入口

- [x] 7.1 实现 `bin/cli.js`：`--project`、`--apply`、`--ref`、`--json`，复用 `io.js` 的 `syncProject`。验证：`node bin/cli.js --help` 退出码 0 且打印用法；`node bin/cli.js --project 不存在 --json` 返回非零退出码与结构化错误。

## 8. 集成验证

- [x] 8.1 全量测试：`cd plugins/dsh-spec-sync && npm test`（`node --test tests/*.test.mjs`）全部通过，且 `lib/` 下无 `fetch`/`fs`/`child_process` 引用（`grep -rn "fetch(\|require(\"fs\")\|from \"node:fs\"" plugins/dsh-spec-sync/lib/` 无输出）。
- [ ] 8.2 真机试运行：安装插件到当前 profile 后，用工具以默认参数对 `skills-market` 跑一次 `spec_sync`（`apply=false`），预期输出「新增 10、更新 34、未变 49、远端多出 0」，与 2026-12-04 实测对账一致；不一致时记录差异并停止进入执行。（待安装插件与 GitLab token 后由用户执行）
- [ ] 8.3 幂等回归：在 8.2 基础上以 `apply=true` 执行一次，再执行一次 `apply=false`，预期第二次为「新增 0、更新 0」。验证：两次输出计数对比。（待安装插件与 GitLab token 后由用户执行）
- [ ] 8.4 生效举证：重启宿主后确认（a）工具列表出现 `spec_sync`、（b）设置页出现该分区、（c）侧边栏出现入口、（d）定时区显示当前宿主的定时可用性（可用、或明确标注不支持）。任一层缺失则如实记录为「部分生效」并报告缺失层。（待安装插件与 GitLab token 后由用户执行）

## Workflow follow-up

- 归档前按 `testMode=normal` 复跑 `npm test` 与 `node --check`；生产构建不在门禁范围。
- 安装与重启宿主由用户执行，实施阶段只做只读核对与命令提供。