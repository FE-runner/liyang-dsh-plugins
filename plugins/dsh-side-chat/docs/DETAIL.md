# 侧栏聊天 · 实现细节

## 为什么是「纯浏览器半」

需求是「主会话不被打断地另开一段对话」。DSH 的 Web 客户端已经有全部零件：

- 右侧栏支持第三方 tab 类型（`ctx.sidebarRightTabs.register`），并且每个 tab 的内容由 `sidebar.right.pane.tab` 这个 seat 提供；
- 会话正文是一个可复用 Factory（`conversation.content`），官方 `ui-subagent` 就是用它把子会话渲染成可对话的侧栏聊天；
- 客户端能自己 `sessions.retain(id)` 获取任意会话的引用，也能 `sessions.fork` / `sessions.create`。

所以 Host 半不需要任何业务逻辑：`index.js` 只提供一个 bundle 行，真正的行为全在 `client.js`。这不是偷懒——把同一件事放到 Host 再暴露一条 Remote，会多一套协议与鉴权，收益为零。

## 入口为什么先在会话头部

第一版的「侧栏新聊天」只注册在 `conversation.composer.dock`，那个座位渲染在输入框下方的状态条里，12px 浅字，实测用户找不到（截图里夹在「缓存命中 98%」和「36%」之间）。所以主入口移到 `conversation.session.header.actions`（order 30，位于后台任务 20 与 IDE 切换 40 之间），做成有边框的胶囊，并且自带三态：`侧栏聊天` → `正在打开…` → 成功回到常态 / 失败显示 `侧栏创建失败`。

这条三态不是为了好看：原来失败只进 `console.warn`，用户看到的就是「点了没反应」，与「没找到」无法区分。现在点击失败会直接显示在按钮上，`newAside` 也因此改为**向上抛错**（`tests` 里有一条专门断言它不许吞掉 rejection）。

## 接线

```
会话行菜单 ──openResource(dsh-resource://sidechat/session/<id>)──▶ 右侧栏 tab
                │                                                    │
                │                                    tab 类型声明 patterns/canOpen/title
                │                                                    │
                └─ resources.open() 保留 SessionReference ◀──────────┘
                                        │
                                  SessionProvider
                                        │
                        renderSlot('sidechat.conversation')
                                        │
                 renderFactorySlot('conversation.content', { variant:'embedded' })
```

几处非显然的决定：

- **自己的子槽名**（`sidechat.conversation`）：`sidebar.chat.conversation` 属于 `ui-subagent`，复用它会和它的注册撞车。子槽由本包的 tab body 用 `children` 自己声明。
- **用 `SessionProvider` 包一层**：`conversation.content` 不接收「独立指定」的会话，它渲染当前位置绑定的会话（`ui-conversation` 的 Known Limitations 明确写了这条）。要用别人的会话，必须由 `SessionProvider` 提供当前位置。
- **资源地址而不是 page tab**：page tab 在同一面板内按 kind 去重，两个不同会话会互相顶掉；资源地址按 `(kind, contentId)` 分 tab，才能并排对比不同会话。
- **fork 用 `sessions.fork` 而不是 `uiWorkspace.forkSession`**：只需要拿到子会话 id 再开 tab，不需要 ui-workspace 的导航与迁移提示，少一个服务依赖。
- **新建空白用 `sessions.create({ cwd })`**：这是 `uiWorkspace.startSession` 内部用的同一个客户端入口（`ui-workspace/src/client/navigation.ts` 的 `createNamed`），但它不会切换主视图——正是本插件需要的那一半。

## 引用生命周期

`resources.open()` 里 `retain`，`finally` 里 `release()`；abort 信号来自 tab 的生命周期。因此：

- tab 在，会话的客户端数据与历史流就在；
- tab 关，引用释放；再开同一会话会重新走一次 `retain`；
- 会话被归档/删除后，`open` 失败，tab 渲染为空而不是崩。

## 测试策略（以及它不证明什么）

`tests/client.test.mjs` 把 `client.js` 当 ESM 导入，喂一个假的 `window.__ModuleLoader__`，再用假 `require` 与假 Cordis context 驱动 factory。覆盖：

- 地址拼装/解析的往返与拒绝分支（乱协议、乱 host、乱路径、坏编码）；
- 该注册的 seat 与等待的服务是否齐全（四个入口 + tab body + 自己的子槽）；
- 各入口调到的 API 是否**恰好**是 `openResource` / `fork` / `create`，参数是否正确；
- 创建失败必须**冒泡**到头部按钮，而不是被吞成一次静默点击；
- 标题回退（有标题用标题，没标题用 id）。

它**不证明**页面真的渲染出来：tab 是否出现、Composer 是否可用、消息是否发得出去，只能在装进 profile 后由真实客户端验证。测试只保证「接线没错、地址没错、不会在装载时炸」。

## 未在运行期证实的三点

1. `conversation.composer.dock` 是否接受 `inject` 面：该 seat 的 catalog 未列 `inject`（输入框下方两个现有占用都是纯展示）。注入是 slot 注册的通用机制、会话行菜单这边已在用，但**没有**在 composer dock 上证实过。
2. tab 标题字段名：摘要里按 `displayTitle` → `title` → id 依次回退，真名以运行期为准。
3. `sessions.retain(..., { source: 'sideChat' })` 的 source 键。文档说消费方 source 键「declaration-merge 可扩展」，即运行期按字符串计引用，不做枚举校验；若宿主真的校验，退路是改用官方已有的键（会把引用计数记到别人名下，需先确认再改）。

若 1 不成立，退路是把「侧栏新聊天」从 composer dock 移到会话行菜单（同一条 `newAside` 调用，只换 seat）。