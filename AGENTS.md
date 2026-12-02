# AGENTS.md

本仓库是 DSH（DeepSeek Harness）插件集合：一个子目录一个插件，各自独立安装，互不依赖。

## 结构约定

- 建新插件前先查市场：用 `plugin_market` 的 `list_indexes` → `list_plugins` 以多组关键词（中英文、功能描述、宿主说法）检索已收录插件，必要时用 `explain_plugin` 看详情。确属同类时先向用户说明差异与取舍（复用 / 接入 / 仍自建），再动手，避免重复造轮子。
- 新插件建在 `plugins/` 下，一个插件一个独立目录。目录浅一点是硬要求：插件市场的 CI 只从仓库根或 `packages/`、`plugins/`、`apps/` 子包读取 `package.json` 里的 `dsh.bundle`，放到别处会被判为不可安装。
- 每个插件目录至少包含 `index.js`、`lib/`、`cordis.patch.yml`、`locale/{zh,en}.json`、`README.md`、`LICENSE`、`package.json`、`tests/`。
- 插件 `package.json` 不设 `private`（这些包要能被 `dsh plugin add` 安装、能发 npm），包名统一用 `@lyhx/` scope（如 `@lyhx/dsh-multi-model-verify`），需声明 `dsh.bundle.patch`、`dsh.manifestVersion`，并写指向本仓库的 `repository.directory`；宿主能力用 `peerDependencies`（如 `@deepseek-ai/dsh-tools`），不引入第三方运行时依赖。
- 纯逻辑放 `lib/`，不碰宿主服务与 I/O，便于 `node --test` 直接覆盖；宿主接线只写在 `index.js`。
- 图标分两处：DSH 界面用 `icon.svg`；市场卡片只收 GitHub 图床的位图，`assets/icon-180.png` 由 `scripts/render-icon.py` 生成，改图形时两处都要更新。
- 根目录不建 `package.json`、不做 workspace；多个插件的测试各跑各的，需要统一命令时再一起评估。

## 开发与验证

- 测试：`cd plugins/<plugin> && npm test`。运行时要求 Node 20+（插件用到 `AbortSignal.any`）。
- 改动后至少跑该插件的全部测试；只改文档时，交付里说明未跑测试的原因，不要含糊成「应该没问题」。
- 安装验收交给插件管理器装目录、工具真正出现在 profile 并调用成功；不要以「文件已写入」或「测试通过」单独宣称生效。
- 不 patch DSH 内置产物；优先走插件与官方扩展点，并留兜底。

## 提交与推送

- 用 Conventional Commits；正文含 `- 动机：`、`- 改动：`、`- 影响：` 三条；一次提交只做一件事（源码、文档、忽略规则分开）。
- 远端：`origin` 是 GitHub（公开），`domob` 是内部 GitLab。推送前确认目标，不默认两边都推。
- 不擅自把内部仓库公开、改可见性或新建公开远端。

## 忽略规则

- `.DS_Store`、`node_modules/`、`*.tmp`、日志与 `.env*` 已忽略；不要用 `git add -f` 绕过。
- 提交前检查 `git status`，确认没有系统文件或临时产物混进来。

## 发布

- 发版流程：改 `plugins/<name>/package.json` 的版本 → 提交 → 打 tag `<name>-v<version>` 推到 `origin`，由 `.github/workflows/publish-plugin.yml` 用 OIDC Trusted Publishing 发布。已发布版本不可变，任何改动都要升版本。
- 新插件**首次发布必须手动**：npm 不支持给尚不存在的包配置 Trusted Publisher，手发一次后再用 `npm trust github <pkg> --file publish-plugin.yml --repo FE-runner/liyang-dsh-plugins --allow-publish` 挂上信任关系。
- 发布验收看 registry 的 `dist-tags.latest` 与 tarball 可下载，而不是 `npm publish` 的回显；新包元数据可能短暂 404，需要轮询。

## 文档

- 仓库根 `README.md` 面向使用者，只做入口；插件细节写在插件自己的 `README.md` 与 `docs/DETAIL.md`。
- 改动涉及安装方式、命令或目录结构时，同步更新对应 README，避免文档与实现漂移。