# @lyhx/dsh-multi-model-verify

DSH 插件：两个模型并排分析同一任务，第三个模型在匿名标签下审核并裁决。

- 工具：`multi_model_verify`、`multi_model_verify_preset`
- 预设：`multi_model_verify_preset` 工具，保存在 `$DSH_HOME/dsh-multi-model-verify/preset.json`
- 只依赖宿主内置的 `tools` 与 `subagents` 服务，无第三方依赖

```bash
npm test
```

安装：

- 本地目录：**Plugins → Add plugin** 选择本目录，或由 Agent 用插件管理器安装本地目录。
- 发布到 npm 后：`dsh plugin --profile <profile> add @lyhx/dsh-multi-model-verify`。