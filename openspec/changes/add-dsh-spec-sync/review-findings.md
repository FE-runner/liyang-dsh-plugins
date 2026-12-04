# 审查未修项

## 代码审查

轮次：第 1 轮（循环因「不可自动修的影响项」终止）｜记录时间：2026-12-04T09:20Z｜基线：`591e2aa`（Change-Stage: apply）

1. [plugins/dsh-spec-sync/lib/plan.js:24-29；plugins/dsh-spec-sync/io.js:335] — 计划条目丢弃 `bytes`，apply 阶段对每个 add/update 重新发起 raw 请求：扫描阶段已把文件字节存入 `remote`（io.js:320），`planSync` 只透传 `{path, hash}`，导致 `item.bytes ?? await readRaw(...)` 恒走回退分支，apply 轮 raw 请求近翻倍，`item.bytes` 成为死代码。
   建议: 用 `new Map(remote.map(r => [r.path, r.bytes]))` 复用已取字节，保留 `readRaw` 作兜底。
   `可自动修复：是`
   `影响落地：否`

2. [plugins/dsh-spec-sync/lib/config.js:36-37；plugins/dsh-spec-sync/lib/paths.js:52-56] — `exclude` 表达式不做匹配器校验，手工误配在运行期才抛错：include 逐项 `isValidPattern`，exclude 只查是否为数组，非法值（如 `[bad`）会通过归一、在 `inScope → toRegExp` 时抛未包装错误使整轮失败。
   建议: exclude 逐项复用 `isValidPattern`，与 include 同口径拒绝落盘。
   `可自动修复：是`
   `影响落地：否`

3. [plugins/dsh-spec-sync/index.js:128-134、index.js:220；plugins/dsh-spec-sync/bin/cli.js:76-83；openspec/changes/add-dsh-spec-sync/specs/spec-sync-schedule/spec.md:48-51] — 工具与 CLI 发起的执行不进 job 表，定时与控制面的同项目互斥对它们不可见：工具经 `lib/tool.js` 直连 `io.syncProject`，CLI 是独立进程，定时 tick 或控制面 run 可在工具执行期间再起一个同项目 apply（幂等使结果收敛，但有双倍请求与 state.json 写竞争），delta 场景「与手动执行互斥」在「手动执行=工具调用」解读下不成立。
   建议: 至少把工具发起的执行注册进 job 表；CLI 跨进程互斥需另定口径（state 文件锁或文档声明边界）。
   `可自动修复：否`
   `影响落地：是`

4. [plugins/dsh-spec-sync/client.js:290-310；plugins/dsh-spec-sync/lib/seats.js:14-27；openspec/changes/add-dsh-spec-sync/tasks.md:38；plugins/dsh-spec-sync/docs/DETAIL.md:45；specs/spec-sync-console/spec.md:23-26] — 座位降级未按已勾选的 tasks 5.4 实现：无 3 秒探测、无告警记录，`lib/seats.js` 的守卫无运行时调用方（client.js 用内联 try/catch 绕开），tasks/DETAIL/spec 三处表述与实现不一致。
   建议: 确认宿主 slots 探测方式后实现超时探测与降级告警并真正消费 `guardSeat`（或收缩 seats.js 至常量）；未确认前把 tasks 5.4 与 DETAIL 表述改回实情。
   `可自动修复：否`
   `影响落地：是`

5. [plugins/dsh-spec-sync/index.js:58、index.js:66-67；plugins/dsh-spec-sync/io.js:297-389；plugins/dsh-spec-sync/client.js:259；specs/spec-sync-console/spec.md:85-92] — 执行期间 `processed/total` 恒为 0，轮询只有状态没有真实进度：进度字段仅任务完成时一次性写入，`syncProject` 无进度回调，spec「轮询提供状态与进度」的进度半边实质缺失。
   建议: 给 `syncProject` 加逐文件进度回调并更新 job 的 `processed/total`，页面运行中渲染进度。
   `可自动修复：否`
   `影响落地：是`

6. [plugins/dsh-spec-sync/index.js:37、index.js:59] — jobs Map 的终结任务永不清理：每次 run 新增条目且无删除路径，按项目查询只匹配 running，按 jobId 查询是唯一入口而客户端不持久化 jobId，终结任务不可达并常驻进程累积。
   建议: 任务进入终态后延迟清理或保留最近 N 条。
   `可自动修复：否`
   `影响落地：否`

7. [plugins/dsh-spec-sync/lib/api.js:18；plugins/dsh-spec-sync/lib/schedule.js:3] — `DEFAULT_SCHEDULE` 常量双份定义，定时逻辑权威在 schedule.js，两处维护会漂移。
   建议: api.js 改为从 `./schedule.js` 导入。
   `可自动修复：是`
   `影响落地：否`

8. [plugins/dsh-spec-sync/README.md:32；plugins/dsh-spec-sync/bin/cli.js:27] — README 记录了不存在的 `--all` 选项：`parseArgs` 对未知选项直接退出 2，裸跑即为全部启用项目。
   建议: README 该行改为 `node bin/cli.js --json`，与 USAGE 对齐。
   `可自动修复：是`
   `影响落地：否`

9. [plugins/dsh-spec-sync/bin/cli.js:25-26] — `--project`/`--ref` 缺值时静默吞掉，`--apply --project`（漏值）会放大为对全部启用项目写入：`argv[++index]` 越界得 undefined，project 退化为「全部项目」而 `--apply` 已置位。
   建议: `--project`/`--ref` 取不到值时按未知选项报错退出。
   `可自动修复：是`
   `影响落地：否`