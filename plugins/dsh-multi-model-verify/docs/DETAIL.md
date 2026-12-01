# 多模型验证

用两个模型独立分析同一任务，再由第三个模型在匿名标签下审核并裁决两份报告。目标是让"结果可信"这件事由跨模型的交叉验证支撑，而不是依赖单次模型的自信。

## 能力

- **对等双路分析**：两位分析员收到完全相同的 prompt，谁也没有额外任务，不会出现"一路更辛苦、一路更宽松"。
- **匿名盲评**：审核员看到的只有"报告 X / 报告 Y"，标签与模型的对应关系在裁决完成后才随结果返回，审核员无法偏袒某个已知模型。
- **质量审计 + 裁决**：审核员逐条检查引用缺失、幻觉、置信度异常、覆盖遗漏，再对分歧给出裁决理由。
- **预设模型**：三个角色的路由保存一次后长期复用，之后调用不必每次指定；临时想换可以只在本次调用覆盖。

## 使用

对 Agent 说"用多模型验证做 X"，或直接调用 `multi_model_verify`：

| 参数 | 说明 |
| --- | --- |
| `task`（必填） | 完整分析任务与期望输出格式，两位分析员收到完全相同的文本 |
| `analyst1` / `analyst2` / `reviewer` | 可选，格式 `provider/model[:effort]`，覆盖本次预设 |
| `blind` | 默认 `true`；设为 `false` 时审核员知道哪份来自哪个模型 |

修改预设：调用 `multi_model_verify_preset`（`get` / `set` / `clear`）。预设保存在 `$DSH_HOME/dsh-multi-model-verify/preset.json`，对所有会话生效。

## 斜杠命令

在输入框敲 `/lyhx-multi_model_verify`，不必先让 Agent 决定要不要做验证：

| 写法 | 作用 |
| --- | --- |
| `/lyhx-multi_model_verify <任务文本>` | 按预设跑一次 |
| `/lyhx-multi_model_verify --blind=false <任务文本>` | 公开评审（默认盲评） |
| `/lyhx-multi_model_verify --analyst1=<provider/model[:effort]> --analyst2=<…> --reviewer=<…> <任务文本>` | 覆盖本次路由，不改预设 |
| `/lyhx-multi_model_verify preset` | 查看预设与文件路径 |
| `/lyhx-multi_model_verify preset set analyst1=<…> analyst2=<…> reviewer=<…> provider=<子 Agent 后端>` | 写入预设（路由写空值表示清除该角色） |
| `/lyhx-multi_model_verify preset clear` | 删除预设文件 |
| `/lyhx-multi_model_verify help` | 完整用法 |

命令在接收命令的 agent 名下直接启动三个子 Agent，**不创建模型回合**：任务文本原样送到两位分析员手里，不经过主模型改写。参数只解析到第一个非参数 token，之后的内容全部算任务文本，因此任务里可以正常出现 `--blind=false` 这类字面量。`--flag=value` 与 `--flag value` 两种写法都接受。

命令与工具、设置页写同一份 `preset.json`、共用同一套校验（`savePreset` / `normalizeRoute`），不存在第二套保存规则。

## 可视化配置

设置页 **Settings → 多模型验证** 提供三个角色的可视化编辑：每个角色选供应商、模型与思考强度（`minimal` / `low` / `medium` / `high` / `xhigh` / `max`，留空为默认）。保存写回同一份 `preset.json`，校验规则与工具一致：非法路由被拒绝且不改动文件；页面还会在「两位分析员同模型」或「审核员与某位分析员同模型」时给出警告，并显示预设文件的绝对路径。

页面与工具共用一条宿主路由 `POST /dsh-multi-model-verify/api/{get|set|clear}`，响应为 `{ ok, value }`，因此不存在两套保存规则。

为什么不复用宿主的插件设置表单：DSH 的设置表单只编辑「由 profile 根 Include 独占寻址」的条目，而 bundle 经自身 patch 插入的行不在该范围内；表单也只暴露 `.volatile()` 字段。因此本插件自带页面，并在 `package.json` 的 `dsh.client` 里声明浏览器半。

已知限制：

- 页面文案目前只有中文，`settings.section` 的导航标签是固定字符串，没有接客户端 locale 服务。
- 页面内拆分 `provider/model[:effort]` 的规则与 `lib/core.js` 的 `parseRoute` 是两处实现，改规则必须同步。
- 没有浏览器自动化时，页面渲染与交互只能人工确认；HTTP 路由可先用 `POST` 探测是否已装载（未注册的路径在宿主里返回 405/404）。

## 局限

- 只在子 Agent 后端支持指定模型时可用；后端不支持会直接报错，不会静默退回同模型。
- 两路分析员是同一个模型时仍会执行，但会在结果里给出警告：同模型盲点无法通过盲评消除。
- 一次运行没有时间上限：它持续到三个子 Agent 都返回，或到你取消调用为止。取消会同时终止子 Agent；不存在「父级先放弃、子 Agent 还在跑」的中间状态，因此重发同一个任务不会额外起 Agent。
- 宿主自带的工具调用超时策略只保护在工具定义里声明了 `timeoutMs` 的工具；本插件的工具没有声明，所以时间边界完全由取消决定。
- 审核员的裁决质量依赖其自身能力；插件只保证匿名与流程对等，不保证裁决一定正确。
- 斜杠命令是一次阻塞执行：期间没有流式进度，结果在裁决完成后一次性呈现；取消走命令自身的取消信号。
