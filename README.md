# liyang-dsh-plugins

个人维护的 DSH（DeepSeek Harness）插件集合。`plugins/` 下每个子目录是一个独立插件，可单独安装，互不依赖。

## 插件

| 插件 | 说明 | 版本 |
| --- | --- | --- |
| [dsh-multi-model-verify](plugins/dsh-multi-model-verify/README.md) | 两个模型并排分析同一任务，第三个模型在匿名标签下审核并裁决 | 0.3.0 |
| [dsh-side-chat](plugins/dsh-side-chat/README.md) | 在右侧栏开另一段对话（已有会话 / 分支 / 无痕侧栏），主会话不被打断 | 0.2.0 |

### dsh-side-chat

主会话跑着的时候，想在旁边再问一摊。侧栏里是 DSH 自带的会话正文与输入框，不是只读预览。

- 入口：会话头部「侧栏聊天」胶囊（主入口）、输入框下方「侧栏聊天」、会话行 `…` 菜单「在右侧栏打开」「分支到右侧栏」
- 不切换主视图，所以当前这轮不中断；分支与新建都是真实会话，之后可回主视图继续
- 纯浏览器半（`client.js`）实现，Host 半为空壳；装完刷新页面即装载，未出现则完全退出重开 DSH
- 详细边界：见插件的 [README](plugins/dsh-side-chat/README.md) 与 [docs/DETAIL.md](plugins/dsh-side-chat/docs/DETAIL.md)

### dsh-multi-model-verify

把"结果可信"交给跨模型交叉验证，而不是单次模型的自信。两位分析员收到完全相同的 prompt，互不知情；审核员只看得到「报告 X / 报告 Y」，标签与模型的对应关系在裁决完成后才返回。

- 工具：`multi_model_verify`（发起验证）、`multi_model_verify_preset`（读写预置路由）
- 预置：三个角色的模型路由保存一次后长期复用，保存在 `$DSH_HOME/dsh-multi-model-verify/preset.json`
- 详细用法与局限：见插件的 [docs/DETAIL.md](plugins/dsh-multi-model-verify/docs/DETAIL.md)

## 安装

插件目录即安装单元。任选一种：

1. 在 DSH 里打开 **Plugins → Add plugin**，选择对应插件目录（如 `plugins/dsh-multi-model-verify`）。
2. 让 Agent 用插件管理器安装该本地目录。

装好后对应的工具会出现在当前 profile 中，无需额外配置。

## 目录结构

```
liyang-dsh-plugins/
├── LICENSE
└── plugins/
    ├── dsh-multi-model-verify/    # DSH 插件
    │   ├── index.js               # Host 半：注册工具
    │   ├── lib/                   # 核心逻辑（路由解析、prompt 构建）与预置存储
    │   ├── cordis.patch.yml       # bundle patch，挂载插件行
    │   ├── locale/                # 中英文插件元信息
    │   ├── docs/DETAIL.md         # 使用说明与局限
    │   ├── tests/                 # node --test 用例
    │   ├── LICENSE
    │   └── package.json
    └── dsh-side-chat/             # 纯浏览器半插件
        ├── index.js               # Host 半：空壳，只为挂载 bundle 行
        ├── client.js              # 全部行为：侧栏 tab 类型、资源、入口
        ├── cordis.patch.yml
        ├── locale/
        ├── docs/DETAIL.md
        ├── tests/
        ├── icon.svg               # 界面图标；assets/icon-180.png 由 scripts/render-icon.py 生成
        ├── LICENSE
        └── package.json
```

插件分两种形态，约定相同：Host 能力放 `index.js` + `lib/`；只改 Web 界面的插件把行为放 `client.js`（`window.__ModuleLoader__.load`），`index.js` 留空壳，并在 `package.json` 里补 `dsh.client` 段与 `./client` 导出。`client.js` 只能 `require` 外部模块（如 `react`），**不能相对引用本目录文件**，所以它的纯逻辑以 `__test` 面导出，由 `tests/` 直接驱动。

## 开发

每个插件自带 `package.json`，脚本在各自目录执行：

```bash
cd plugins/dsh-multi-model-verify
npm test
```

- 运行要求：Node 20+（代码用到 `AbortSignal.any`）
- 运行时依赖：宿主提供的 `@deepseek-ai/dsh-tools`（在插件的 `peerDependencies` 中声明），无第三方依赖

新增插件时保持同一约定：在 `plugins/` 下建独立目录，包含 `package.json`（含 `dsh.bundle.patch`）、`cordis.patch.yml`、`locale/`、`README.md`、`LICENSE`，纯逻辑放 `lib/` 并配测试。

## 发布

- npm：`cd plugins/dsh-multi-model-verify && npm publish --access public`。包的 `repository.directory` 指回本仓库，市场据此把包与仓库关联。
- 上架市场：市场（dshmarket）只收录 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 清单里的来源，需向其提一条 `data/plugins/*.yml` PR；草稿见 [submission/](submission/)。

## License

MIT，见 [LICENSE](LICENSE) 与各插件目录内的 `LICENSE`。