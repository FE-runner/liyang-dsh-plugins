# Tasks

## 1. 插件骨架与元信息

- [ ] 1.1 创建 `plugins/dsh-spec-sync/` 目录与 `package.json`：包名 `@lyhx/dsh-spec-sync`、`type: module`、`exports`（含 `./client`）、`files`、`license`、`repository.directory`、`peerDependencies` 仅 `@deepseek-ai/dsh-tools`、`dsh.bundle.patch`、`dsh.manifestVersion`、`dsh.client`（`platform: "web"`、`inject: ["@deepseek-ai/dsh-client-ui-primitives"]`）。验证：`node -e "JSON.parse(require('fs').readFileSync('plugins/dsh-spec-sync/package.json'))"` 通过，且 `dependencies` 字段不存在。
- [ ] 1.2 写 `cordis.patch.yml`：`insert` 一行 `id: dsh-spec-sync`、`name: '@lyhx/dsh-spec-sync'`、`config: {}`。验证：`node -e` 读取后 `@lyhx/dsh-spec-sync` 字符串存在，文件仅含该 insert 条目。
- [ ] 1.3 补齐 `locale/zh.json`、`locale/en.json`、`icon.svg`、`assets/icon-180.png`（由 `scripts/render-icon.py` 生成）、`LICENSE`。验证：两个 JSON 可解析、`icon.svg` 与 `assets/icon-180.png` 同时存在。
- [ ] 1.4 建立 `README.md`（安装、配置、四入口用法、凭据位置与 0600 说明）与 `docs/DETAIL.md`（数据流与判定逻辑）。验证：两份文件存在且包含「credentials.json」「0600」「dry-run」三个关键词。
- [ ] 1.5 `index.js` 顶层导出 `name` 与 `inject = ["tools"]` 的空实现，`client.js` 与 `bin/cli.js` 占位。验证：`node --check index.js && node --check client.js && node --check bin/cli.js` 全部退出码 0。

## 2. 纯逻辑层（`lib/`，零 I/O）

- [ ] 2.1 实现 `lib/paths.js`：include/exclude 匹配、`external_id` 生成、`folder_path`（父目录）、仅接受 `.md`。验证：`tests/paths.test.mjs` 覆盖默认仅取 `openspec/specs/**`、追加 `docs/**` 后生效、`changes/**` 与 `archive/**` 恒排除、`folder_path` 等于父目录。
- [ ] 2.2 实现 `lib/plan.js`：输入远端 `{path, hash}` 集合与服务端 `{external_id, content_hash}` 集合，输出 `add/update/unchanged/remoteOnly` 四分类，四类互斥且并集覆盖远端全部文件。验证：`tests/plan.test.mjs` 断言四类计数之和等于远端文件数，且 `remoteOnly` 不含上传候选。
- [ ] 2.3 实现 `lib/report.js`：摘要文本（新增/更新/未变/远端多出）与 JSON Lines 明细行生成，且对传入值做脱敏（形如 `ghp_`、`Bearer ` 的片段替换为 `***`）。验证：`tests/report.test.mjs` 断言摘要四数自洽、明细每行可 `JSON.parse`、注入含 token 的字符串后输出中不含该 token。
- [ ] 2.4 实现 `lib/config.js`：`projects.json` 读取后的归一与校验（kb_id 正整数、ref 非空、include 为字符串数组），返回 `{ ok, value | errors }`。验证：`tests/config.test.mjs` 覆盖合法配置通过、kb_id 为字符串时返回错误、空 ref 返回错误、缺省时补 `include=["openspec/specs/**"]` 与 `ref="master"`。

## 3. I/O 层（`io.js`，唯一网络出口）

- [ ] 3.1 实现 `createGitLab({ token, fetch })`：`listTree(project, ref)` 按 `x-next-page` 分页拉全，`readRaw(project, path, ref)` 返回原始字节。验证：`tests/io-gitlab.test.mjs` 用注入的假 `fetch` 模拟两页返回，断言合并结果条数正确、请求 URL 含正确 `ref`。
- [ ] 3.2 实现 `createContext0({ endpoint, key, fetch })`：`listDocuments(kbId)` 按 `page/size` 拉全并校验 `code === 0`，`upload(kbId, { externalId, folderPath, title, bytes })` 以 multipart 提交。验证：`tests/io-context0.test.mjs` 用假 `fetch` 断言分页拉全、`code!=0` 时抛错、multipart 内含 `external_id` 与 `folder_path` 字段。
- [ ] 3.3 在 `io.js` 内实现并发池（默认 4）与退避重试（限流/5xx），单文件失败收集到失败列表。验证：`tests/io-retry.test.mjs` 断言并发峰值不超过 4、首次 429 后重试成功、持续失败只进失败列表不抛出。
- [ ] 3.4 实现凭据解析：`resolveCredentials()` 依次读插件凭据文件 → 环境变量 → 宿主凭据服务，返回 `{ gitlabToken, context0Key, endpoint, source }`；文件写入用 `mode 0o600`。验证：`tests/io-credentials.test.mjs` 断言三级优先级、三级皆空时抛「未配置凭据」、写入后 `stat.mode & 0o777 === 0o600`。
- [ ] 3.5 实现 `syncProject({ project, apply })`：串联 tree → raw → plan → （apply 时）upload → 回读校验 → report，导出结构化结果供四入口复用。验证：`tests/io-sync.test.mjs` 以假 fetch 断言 `apply=false` 时零 upload 调用、`apply=true` 只对 add/update 调 upload、回读哈希不一致时整体标记失败。

## 4. 工具入口

- [ ] 4.1 在 `index.js` 用 `defineTool` 注册 `spec_sync`，参数 `{ project?: string, apply?: boolean, ref?: string }`，默认 `apply=false`，返回摘要文本（含四类计数）。验证：`tests/tool.test.mjs` 以假依赖断言默认不写库、未知项目名返回错误文本、执行路径返回四类计数。
- [ ] 4.2 工具错误路径：缺凭据、未知项目、运行中重复提交，均返回可读错误而非抛栈。验证：同一测试文件断言三种错误文案存在且不含堆栈。

## 5. 控制面路由与页面

- [ ] 5.1 在 `index.js` 用 `ctx.inject(["webServer","connection"])` 注册 `ROUTE = "/dsh-spec-sync/api"`，按路径后缀分派 `get/set/test/run/status/clearCredential`，POST-only 且做 `connection.requestRejection` 校验。验证：`tests/api.test.mjs`（对 `lib/api.js` 纯面）断言 `get` 不返回凭据明文、`set` 校验失败不落盘、`status` 对未知 job 返回不存在。
- [ ] 5.2 实现 `lib/api.js` 纯 API 面（操作 get/set/test/run/status/clearCredential），I/O 通过注入。验证：同 5.1 的测试文件全部通过。
- [ ] 5.3 `client.js` 注册控制面组件（项目表格、凭据输入、连接自检、执行与进度、定时设置），支持 `locale` 文案；发起执行前需一次显式二次确认，运行中再次提交时展示「已在执行」提示。验证：`node --check client.js` 通过，源码中出现 `sidebar.panellist`、`main`、`settings.section` 三个座位常量，且存在二次确认分支。
- [ ] 5.4 实现座位探测与降级：3 秒内探测不到 `sidebar.panellist` 则不注册该项，写一条告警，`settings.section` 与工具照常。验证：`tests/seats.test.mjs` 断言探测失败时返回降级结果且不抛错。

## 6. 定时

- [ ] 6.1 在 `index.js` 用宿主 timer 每小时 tick，读 `state.json.lastSuccessAt`，满足「距上次成功超过配置小时数且无运行中任务」时触发一次执行；关闭时不触发。验证：`tests/schedule.test.mjs` 注入可控时钟，断言四种情形（未到间隔/超间隔/关闭/运行中）各自行为正确。
- [ ] 6.2 执行结果写 `state.json`（`lastSuccessAt`、最近一次四类计数），重启后可读；保存定时设置后回读生效值。验证：同一测试断言写入后重新加载得到相同值，且保存回读不一致时报告失败。

## 7. CLI 入口

- [ ] 7.1 实现 `bin/cli.js`：`--project`、`--apply`、`--ref`、`--json`，复用 `io.js` 的 `syncProject`。验证：`node bin/cli.js --help` 退出码 0 且打印用法；`node bin/cli.js --project 不存在 --json` 返回非零退出码与结构化错误。

## 8. 集成验证

- [ ] 8.1 全量测试：`cd plugins/dsh-spec-sync && npm test`（`node --test tests/*.test.mjs`）全部通过，且 `lib/` 下无 `fetch`/`fs`/`child_process` 引用（`grep -rn "fetch(\|require(\"fs\")\|from \"node:fs\"" plugins/dsh-spec-sync/lib/` 无输出）。
- [ ] 8.2 真机试运行：安装插件到当前 profile 后，用工具以默认参数对 `skills-market` 跑一次 `spec_sync`（`apply=false`），预期输出「新增 10、更新 34、未变 49、远端多出 0」，与 2026-12-04 实测对账一致；不一致时记录差异并停止进入执行。
- [ ] 8.3 幂等回归：在 8.2 基础上以 `apply=true` 执行一次，再执行一次 `apply=false`，预期第二次为「新增 0、更新 0」。验证：两次输出计数对比。
- [ ] 8.4 生效举证：重启宿主后确认（a）工具列表出现 `spec_sync`、（b）设置页出现该分区、（c）侧边栏出现入口。任一层缺失则如实记录为「部分生效」并报告缺失层。

## Workflow follow-up

- 归档前按 `testMode=normal` 复跑 `npm test` 与 `node --check`；生产构建不在门禁范围。
- 安装与重启宿主由用户执行，实施阶段只做只读核对与命令提供。