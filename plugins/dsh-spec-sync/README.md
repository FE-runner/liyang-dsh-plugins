# dsh-spec-sync

把 GitLab 仓库里的规格文档，按**内容哈希**同步进 Context0 知识库和/或飞书知识库（Wiki）。缺的补、内容不一致的覆盖、一致的跳过；默认只读，不删除任何文档。

## 安装

```sh
dsh plugin --profile <name> add @lyhx/dsh-spec-sync
# 或从本仓库目录安装
dsh plugin --profile <name> add ./plugins/dsh-spec-sync
```

安装后需重启宿主；重启后应能看到：

- 工具 `spec_sync`
- 设置页中的「规格同步」分区

## 用法

工具（会话内）：

```
spec_sync({ project?: "skills-market", apply?: false, ref?: "master", target?: "all" })
```

命令行（可接外部定时器）：

```sh
node bin/cli.js --project skills-market                 # 只读试运行
node bin/cli.js --project skills-market --apply         # 真正写入（按项目配置双写或单写）
node bin/cli.js --project skills-market --target feishu # 仅同步飞书 Wiki
node bin/cli.js --json                                  # 全部启用项目，结构化输出
```

设置页「规格同步」里可以直接配置、试运行、执行并看进度；执行前需要二次确认。

## 默认口径

| 项 | 默认 | 可改 |
| --- | --- | --- |
| GitLab 路径 | 无（必填） | 每项目 `gitlab`；可填完整 `http(s)://host/group/repo.git` 或 `group/repo` |
| 项目名称 | GitLab 路径最后一段 | 每项目 `name` |
| 同步目录 | `openspec/specs/**` | 每项目 `include` 可多选或追加目录 |
| 分支 | `master` | 每项目 `ref` |
| 目标库 | 每项目 `kb_id`（Context0）与/或 `feishu`（`space_id` + `parent_node_token`） | 至少配一个；两者都配即双写 |
| 排除 | `openspec/changes/**` 与 `**/archive/**` | 恒排除 |

GitLab 路径填完整 URL 时，API 根按该主机 `/api/v4` 推导，自建 GitLab（如 `http://git.domob-inc.cn/...`）不需要另配地址。名称随路径自动填最后一段，可手改。

### 飞书 Wiki 目标

在「凭据」区配置一次 **飞书 App ID / App Secret** 与 **默认飞书 Wiki 根链接**（`https://xxx.feishu.cn/wiki/wikcnxxxx`）后，保存项目时会在该知识空间**根级**（与「首页」平级）自动匹配或新建同名项目节点，再按仓库目录结构建子节点与文档；把根链接清空并保存即停用飞书同步。节点结构说明：

- 项目节点建在空间根级，不再挂在所链接的页面下面；
- 文档覆盖采用「清空正文 → 按 Markdown 重建」，`node_token` 与链接保持不变；
- Markdown 中的表格若超过飞书上限（9 行 × 9 列）会被拆成多张表，每张保留表头。

「一键授权/加成员」按钮会尝试把应用加入目标知识空间并复核连通性；若仍缺开放平台权限，会给出直达应用权限页的链接（需开通 `wiki:wiki`、`docx:document`、`docx:document.block:convert` 并发布版本）。

因飞书 docx 写入限流（约 2–3 请求/秒），单篇含大量表格的长文档（如万级字节的 README）首次写入需数分钟，属预期行为；后续按内容哈希增量，仅变更文档才会重写。

## 数据与凭据

所有用户数据都在插件数据目录下，**不在 git 工作区**：

```
$DSH_HOME/dsh-spec-sync/
├── projects.json        项目配置（控制面可读写回显）
├── credentials.json     GitLab Token、Context0 Key 与飞书 App 凭据，权限 0600
├── schedule.json        定时设置
├── state.json           每个项目的上次成功执行与最近计数
├── feishu-state.json    飞书 Wiki 节点映射与内容哈希（用于增量对比与原地覆盖）
└── logs/<时间戳>.jsonl   运行明细（已脱敏）
```

**dry-run 是默认行为**：任何入口在不显式要求执行时都不会写知识库。

**密钥只写不回显**：控制面保存后只显示「已配置」，任何响应、日志与报告都不含明文；`credentials.json` 权限为 `0600`。凭据解析顺序为「凭据文件 → 环境变量（`SPEC_SYNC_GITLAB_TOKEN` / `SPEC_SYNC_CONTEXT0_KEY` / `SPEC_SYNC_FEISHU_APP_ID` / `SPEC_SYNC_FEISHU_APP_SECRET`）→ 宿主凭据服务」，缺失所需凭据时立即失败。飞书自建应用需开通 `wiki:wiki`、`docx:document`、`docx:document.block:convert` 权限并加入目标知识空间成员。

## 不做什么

不自动删除知识库文档；不做项目自动发现；不看 `master`/`main` 以外的分支（需显式配置）；不上传 `changes/**` 与 `archive/**`；不做系统级定时器（宿主未运行即不执行、也不补历史）；页面不支持 cron 表达式；**CLI 在宿主进程之外发起，不参与同项目的运行互斥**（互斥只在宿主进程内的工具、控制面与定时之间生效）。

## 开发

```sh
cd plugins/dsh-spec-sync && npm test
```

测试用 `node --test`，覆盖 `lib/` 的纯逻辑与 `io.js` 的注入式 I/O。