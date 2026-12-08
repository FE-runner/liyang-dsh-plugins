# dsh-spec-sync 细节

## 判定逻辑

同步的正确性只依赖一件事：文件**原始字节**的 SHA-256 是否等于服务端返回的 `content_hash`。已实测该口径成立（同一批文档中逐字节匹配与历史版本匹配都能对上），因此不需要"上次同步到哪个提交"这类游标。

```
远端文件 raw bytes -> sha256 -> h_local
        |
        +-- 服务端无同 external_id ---------> ADD
        +-- 有，但 content_hash != h_local -> UPDATE
        +-- 有，且相等 --------------------> UNCHANGED

服务端有、远端无、且路径命中同步范围 --> REMOTE-ONLY（只报告）
```

计数口径：`ADD + UPDATE + UNCHANGED` 等于本次扫描文件总数；`REMOTE-ONLY` 单列，不参与该和。服务端文档集合先按 `include`/`exclude` 规则裁剪，范围外的文档（例如默认配置下的 `docs/**`）不参与判定。

## 分层

| 位置 | 职责 | 是否碰 I/O |
| --- | --- | --- |
| `lib/paths.js` | 路径匹配、`external_id`、`folder_path` | 否 |
| `lib/gitlab.js` | GitLab 地址解析：API 根、项目路径、默认名称 | 否 |
| `lib/plan.js` | 四分类判定 | 否 |
| `lib/report.js` | 摘要与 JSON Lines 明细、脱敏 | 否 |
| `lib/config.js` | 配置归一与校验、飞书 Wiki 链接解析 | 否 |
| `lib/markdown-tables.js` | 超限表格拆分为飞书可接受的形状 | 否 |
| `lib/api.js` | 控制面 API 纯逻辑面 | 否 |
| `io.js` | GitLab/Context0 请求、并发、重试、凭据、日志落盘 | 是 |
| `index.js` | 工具、路由、定时接线 | 宿主服务 |
| `client.js` | 控制面组件与座位 | 浏览器 |
| `bin/cli.js` | 外部调用入口 | 是（经 `io.js`） |

四个入口（工具 / 页面 / 定时 / 命令行）共用同一份 `io.js` 与 `lib/`，因此报告数字必须一致。

## GitLab 地址

`project.gitlab` 支持两种写法：

- 完整 URL：`http(s)://host/group/repo.git`
- 仓路径：`group/repo`

解析规则：API 根取 `<protocol>//<host>/api/v4`；项目路径去掉首尾 `/` 与结尾 `.git`；默认名称取路径最后一段。因此自建 GitLab 直接填完整 URL 即可，不需要另配 GitLab 地址。若 GitLab 挂在子路径（如 `https://host/gitlab/...`），API 根仍按主机根推导，需要改这段规则。

## 定时

宿主内 tick（默认每小时）检查每个启用项目：距该项目的「上次成功执行」超过间隔（默认 24 小时）且当前无运行中任务时，触发一次 `apply=true` 执行。

- **只有 `apply=true` 且整轮未失败的执行**才更新该项目的上次成功时间；试运行不更新，因此不会被空跑抑制。
- 定时设置存 `schedule.json`，运行状态存 `state.json`，两者分开：设置由人改、状态由程序写。
- 宿主未提供 timer 服务时禁用定时并在控制面标注，工具与页面照常。

## 飞书 Wiki 目标

一个项目可以同时同步到 Context0 与飞书 Wiki（双写），由配置决定：有 `kb_id` 就写 Context0，有 `feishu.space_id` + `feishu.parent_node_token` 就写飞书；两者都没有视为配置错误。

**节点位置**：凭据区的「默认飞书 Wiki 根链接」只用来定位知识空间（解析 `space_id`）。项目节点建在空间**根级**（与「首页」平级），不挂在被链接的那个页面下面；项目节点下按仓库目录结构建子节点，叶子节点才是文档。

**幂等与增量**：飞书节点没有 `external_id` / `content_hash`，因此 `feishu-state.json` 按 `项目::空间::父节点` 记录 `路径 -> { nodeToken, objToken, contentHash }`。判定仍复用 `planSync` 的哈希三分类；写入时保持 `node_token` 不变，只清空文档正文再按 Markdown 重建，链接不会失效。

**写入路径**（都是飞书开放平台 REST，无第三方依赖）：

1. `POST /docx/v1/documents/blocks/convert` 把 Markdown 转成 block 描述；
2. 普通 block 走 `.../blocks/:id/descendant` 批量插入（每批 ≤ 500 块）；
3. **表格只能走 `.../children` 建块**，再逐 cell 用 `descendant` 填内容——descendant 不接受表格块，嵌套 `children` 也不被接受。

**飞书侧硬限制**（实测）：

| 限制 | 现象 | 处置 |
| --- | --- | --- |
| 单表 ≤ 9 行 × 9 列 | `1770001 invalid param` | `lib/markdown-tables.js` 拆成多张，每张保留表头；代码块内的表格不动 |
| `table.property` 只收 `row_size` / `column_size` | 传 `column_width` / `merge_info` 即 `1770001` | 建表时只传行列数 |
| 写入限流约 2–3 请求/秒 | 并发写压测 40 次里 32 次 `429` | 单元格并发 2、文档并发 2，并对写请求做 400ms 节流 |
| 限流也可能伪装成 `HTTP 400 + code 99991400` | 只按状态码判断会误判为不可重试 → 整篇失败 | 重试逻辑识别 business code 后仍重试 |

一次「一键授权/加成员」会尝试把应用加入目标知识空间（经本机 `lark-cli --as user` 解析空间并加成员），随后复核读权限；仍失败则返回开放平台权限页直达链接。应用侧需 `wiki:wiki`、`docx:document`、`docx:document.block:convert` 并发布版本。

**吞吐预期**：全量首同步按文档大小计，含大量表格的长文档（万级字节）可达数分钟；之后按哈希增量，只有内容变化的文档才会重写。控制面的进度条按文件数推进，单篇大文档期间会停在同一计数上。

## 座位

`client.js` 只贡献一个座位：`settings.section`（设置页分区）。注册走 `seatGuard`（注册失败即降级、`console.warn` 留告警、页面顶部标注不可用座位）。配置、试运行、执行与定时都在这一个控制面里，不再贡献侧栏入口或主区域面板，避免同一份配置出现多个入口。

| 座位 | 形态 | 作用 |
| --- | --- | --- |
| `settings.section` | 设置页分区 | 配置、试运行、执行与定时控制面 |

## 已知边界

- 单轮判定；不跨轮记忆。服务端若改了 `content_hash` 算法，靠「上传后回读不一致」当场发现并停止写库，而不是靠多轮统计。
- 每轮全量拉取文件内容（默认范围约 93 个文件）。项目数显著增长时应改用整仓 archive 取回；那需要自带 tar 解析，本次未做。
- 宿主重启会丢内存中的执行任务；页面通过「按项目名查询当前任务」恢复展示，查不到就提示重跑。
- 飞书目标不做远端删除，也不移动既有节点的位置；超出范围的存量节点只会留在原处。
- 飞书覆盖是「清空正文 + 重建」，因此文档内的评论、行内提及等富内容会随重建丢失，只保留 Markdown 能表达的部分。
- Context0 前面有网关安全规则：上传体若命中路径穿越特征（实测 `../../etc/passwd`）会被直接重置连接（`ECONNRESET`，无 HTTP 状态码）。插件据此判为内容拒收、不重试并给出可解释报错；含该字样的规格需用 `exclude` 排除或由管理员放行。
- 运行互斥依赖宿主进程内的任务表：工具、控制面与定时共享它，**CLI 是独立进程，不在互斥范围内**。用 CLI 与宿主并发跑同一项目时不会写错数据（幂等兜底），但会有重复请求与 `state.json` 写竞争。