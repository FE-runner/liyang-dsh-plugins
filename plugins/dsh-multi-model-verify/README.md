# @lyhx/dsh-multi-model-verify

DSH 插件：两个模型并排分析同一任务，第三个模型在匿名标签下审核并裁决；角色路由可在设置页可视化配置。

- 工具：`multi_model_verify`、`multi_model_verify_preset`
- 设置页：**Settings → 多模型验证**（三个角色的供应商/模型/思考强度 + 单次调用时间预算）
- 预设：保存在 `$DSH_HOME/dsh-multi-model-verify/preset.json`，全机共用；设置页与 `multi_model_verify_preset` 读写同一份
- 只依赖宿主内置的 `tools`、`webServer`、`connection` 与 `subagents` 服务，无第三方依赖

```bash
npm test
```

安装：

- 本地目录：**Plugins → Add plugin** 选择本目录，或由 Agent 用插件管理器安装本地目录。
- 发布到 npm 后：`dsh plugin --profile <profile> add @lyhx/dsh-multi-model-verify`。
- 安装或更新后**完全退出并重新打开 DSH**：宿主半（工具与设置页路由）与浏览器半（`client.js`）都要重启才装载。

配置与验收：

- 打开 Settings 里的「多模型验证」，改完点保存，下一次 `multi_model_verify` 调用即生效。
- 不想开页面时，仍可让 Agent 调 `multi_model_verify_preset`（`get`/`set`/`clear`），或直接改上面的 JSON（写入时不校验，读取时会校验 JSON 格式）。
