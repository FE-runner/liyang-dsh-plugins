# 审查未修项

## 方案审查

轮次：第 1 轮（循环因「不可自动修的影响项」终止）｜记录时间：2026-12-04T08:45Z｜基线：`6eece33`（Change-Stage: propose）

1. [specs/spec-sync-console/spec.md「项目配置的编辑与校验」；tasks.md 2.4/5.3] — 该 Requirement 的 SHALL 细项在 tasks 中无逐项落点：①「保存前 SHALL 校验目录表达式语法合法」——tasks 2.4 仅校验 include 为字符串数组（类型），无 glob 语法合法性校验的任务与验证；②「编辑启用开关」——tasks 5.3 控制面组件清单与 2.4 config 归一均未出现项目级启用开关，其关闭语义（跳过试运行还是仅跳过定时）全文档未界定。
   建议: 在 2.4/5.3 补对应任务与验证，并先拍板「目录表达式合法性」的判定口径（如以 paths.js 的 matcher 能否解析为准）与启用开关的字段名、默认值、关闭语义。
   `可自动修复：否`
   `影响落地：是`

2. [specs/spec-sync/spec.md「运行报告与脱敏」；tasks.md 2.3/3.5] — tasks 只覆盖明细的格式化（2.3 生成 JSON Lines 行），没有任何任务实现或验证「写入插件数据目录文件」这一 SHALL；6.2 的 `state.json` 只存 `lastSuccessAt` 与四类计数，不承担明细落盘。
   建议: 在 3.5（或单独任务）补「运行结束将 JSON Lines 明细写入插件数据目录」及对应测试断言。
   `可自动修复：是`
   `影响落地：是`

3. [specs/spec-sync-schedule/spec.md「补偿式定时触发」「定时状态可回读」；design.md D7；tasks.md 6.1/6.2] — 定时子系统的三个口径未定义且未列入 design Open Questions：①「距上次成功执行」是否包含试运行（apply=false）与手动/工具/CLI 入口的执行；②「触发一次执行」的项目范围未定（全部配置项目还是逐个），单一 `lastSuccessAt` 在多项目下的归属随之未定；③定时开关与间隔的持久化位置未指定（`cordis.patch.yml` 的 `config: {}` 为空）。
   建议: 在 design 补一节定时口径（成功执行的定义与写 `state.json` 的入口集合、触发范围、设置持久化介质），并在 6.1/6.2 的验证条件中体现。
   `可自动修复：否`
   `影响落地：是`

4. [specs/spec-sync-console/spec.md「页面内异步执行」Scenario「长任务不阻塞页面」；design.md D6；tasks.md 5.1/5.3] — spec 要求「发起执行后刷新页面仍显示该任务的进行中状态与进度」，但 D6 的 status 按 `jobId` 返回，页面刷新后客户端没有任何重新获得运行中 jobId 的机制；`Map<projectName, job>` 支持按项目名查询当前任务，但文档未规定 status 可按项目查询，也未规定客户端持久化 jobId。
   建议: 明确 status 查询键（按项目名返回当前任务，或规定客户端持久化 jobId 并在 5.3 验证）。
   `可自动修复：否`
   `影响落地：是`

5. [design.md D7；proposal.md Impact；tasks.md 1.1/8.4] — 定时能力以「profile 已启用的 `@deepseek-ai/cordis-plugin-timer`」为前提，但 tasks 1.1 的 `peerDependencies` 仅声明 `@deepseek-ai/dsh-tools`；在 timer 未启用的环境上 schedule 能力将静默失效，文档未给检测或降级路径。同时 8.4 生效举证只覆盖工具/设置页/侧边栏三层，不含定时层。
   建议: 先核实 DSH 插件间依赖的正确声明方式（peerDependencies 或 cordis.patch.yml）并落实，同时在 8.4 增加定时层生效核对（或显式声明其为 unit-test 级验证的边界）。
   `可自动修复：否`
   `影响落地：是`

6. [design.md Risks 第 1 条 与 D1；tasks.md 3.5] — Risks 写「若同一 `external_id` 连续两轮都被判为 `update` 且回读哈希仍不等于本地哈希，则报错停止写库」，而「连续两轮被判 update」需要跨轮逐文件记忆，与 D1「判定完全无状态、不写游标」及「`state.json` 只存 `lastSuccessAt` 与最近结果」的设计原则冲突；tasks 3.5 只落实了单轮内的回读校验。
   建议: 把该风险缓解改写为单轮口径（同一文件上传后回读不一致→重试一次→仍不一致则报「哈希口径不匹配」并停止写库），或显式为该检测增加持久状态并说明存放位置。
   `可自动修复：否`
   `影响落地：否`