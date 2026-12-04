# spec-sync Specification

## Purpose

把远端 GitLab 仓库中的规格文档，按内容哈希与 Context0 知识库做无状态差集同步：缺的补、旧的覆盖、同的跳过，默认只读、不删除任何文档。

## Requirements

### Requirement: 同步来源与范围可配置

系统 SHALL 通过远端 GitLab API 读取文件内容，不要求本地存在该仓库的克隆。默认仅同步 `openspec/specs/**/*.md`，默认分支为 `master`；每个项目 SHALL 可指定自己的分支与额外目录；`openspec/changes/**` 与 `**/archive/**` SHALL 在任何配置下都被排除。

#### Scenario: 默认配置只取规格目录

- **WHEN** 项目未指定分支与额外目录
- **THEN** 请求使用 `ref=master`，且待同步集合仅包含 `openspec/specs/` 下的 Markdown 文件

#### Scenario: 项目改分支并追加目录

- **WHEN** 项目配置 `ref=main` 且额外目录包含 `docs/**`
- **THEN** 请求使用 `ref=main`，且集合同时包含 `docs/` 下的 Markdown 文件

#### Scenario: 过程文档恒排除

- **WHEN** 额外目录被配置为 `openspec/**`
- **THEN** `openspec/changes/` 与 `openspec/changes/archive/` 下的文件不出现在待同步集合中

### Requirement: 基于内容哈希的幂等判定

系统 SHALL 以仓库相对路径作为 `external_id`，用文件原始字节的 SHA-256 与服务端返回的 `content_hash` 比较来决定动作：知识库中不存在则新增，存在但哈希不同则覆盖，哈希相同则跳过。系统 SHALL NOT 依赖本地游标、上次同步时间或上次提交记录。判定前 SHALL 把服务端文档集合按本次同步范围（即路径命中该项目的 include/exclude 规则）裁剪；范围外的文档 SHALL NOT 参与判定，也不计入 `remote-only`。

#### Scenario: 重复运行不产生变更

- **WHEN** 内容未变的情况下连续执行两次
- **THEN** 第二次报告新增 0、更新 0，且不发出任何上传请求

#### Scenario: 单个文件变更只产生一条更新

- **WHEN** 只有一个规格文件内容发生变化
- **THEN** 本次执行只对该文件产生一条更新，其余文件计入未变

#### Scenario: 分页结果全部纳入判定

- **WHEN** 知识库文档总数超过单页返回上限
- **THEN** 全部页的条目都参与哈希比较，不因分页而重复上传或误判缺失

### Requirement: 默认只读且不删除远端条目

系统 SHALL 默认以试运行方式执行，此时 SHALL NOT 向知识库写入任何内容；仅当调用方显式请求执行时才上传。系统 SHALL NOT 删除知识库中的文档，服务端存在而源端不存在的条目 SHALL 仅被列入 `remote-only` 报告。

#### Scenario: 试运行零写入

- **WHEN** 以默认参数执行
- **THEN** 不发出上传请求，只输出将新增与将更新的条目清单

#### Scenario: 显式执行才写入

- **WHEN** 调用方显式请求执行
- **THEN** 仅对判定为新增或更新的条目发出上传请求

#### Scenario: 远端多余条目只报告

- **WHEN** 知识库存在源端已不存在、且路径属于本次同步范围的 `external_id`
- **THEN** 该条目出现在 `remote-only` 报告中，且不发出删除请求

### Requirement: 凭据解析与安全存储

系统 SHALL 按「插件凭据文件 → 环境变量 → 宿主凭据服务」的优先级解析 GitLab Token 与 Context0 Key，并 SHALL 将插件凭据文件置于插件数据目录、权限为 `0600`。三处均未配置时系统 SHALL 立即失败并给出明确错误，SHALL NOT 执行部分任务。

#### Scenario: 缺少凭据时立即失败

- **WHEN** 三处都没有可用的 GitLab Token
- **THEN** 执行在读取仓库之前终止，并返回“未配置凭据”类错误

#### Scenario: 凭据文件权限受限

- **WHEN** 首次写入插件凭据文件后检查其权限
- **THEN** 文件为仅所有者可读写（`0600`）

### Requirement: 运行报告与脱敏

系统 SHALL 在每次运行结束时给出新增、更新、未变、远端多出四类计数，其中新增、更新与未变三者之和 SHALL 等于本次扫描到的文件总数，远端多出 SHALL 单列、不计入该和；明细 SHALL 写入插件数据目录下的 JSON Lines 文件。报告、日志与错误信息 SHALL NOT 包含凭据明文。

#### Scenario: 计数口径自洽

- **WHEN** 一次运行结束
- **THEN** 新增、更新、未变三者之和等于本次扫描文件总数，远端多出单列，不参与该和

#### Scenario: 明细落文件

- **WHEN** 一次运行结束
- **THEN** 插件数据目录下生成一条可读的 JSON Lines 运行记录

#### Scenario: 认证失败不泄露密钥

- **WHEN** 使用无效 Token 触发 401
- **THEN** 错误与日志中只出现认证失败描述，不出现该 Token 的任何片段

### Requirement: 失败隔离与限流退避

单个文件处理失败 SHALL NOT 中断整轮同步。系统 SHALL 以默认不超过 4 的并发读取文件，并在遇到限流或服务端错误时按退避重试；重试耗尽后 SHALL 把该条目计入失败列表并继续处理其余文件。

#### Scenario: 单文件失败不影响其余

- **WHEN** 某个文件反复读取失败
- **THEN** 该文件进入失败列表，其余文件照常完成并被报告

#### Scenario: 限流后退避重试

- **WHEN** 服务端返回限流响应
- **THEN** 系统等待后重试同一请求，而非立即判定失败

#### Scenario: 并发不超过上限

- **WHEN** 待读取文件数大于并发上限
- **THEN** 同时在途的请求数不超过配置的并发上限

### Requirement: 多入口共用同一实现

系统 SHALL 提供工具、控制面与命令行三个入口，三者 SHALL 复用同一份同步实现与同一份报告口径。命令行入口 SHALL 支持指定项目、分支、是否执行以及结构化输出，且默认相同于工具的只读行为。

#### Scenario: 三入口报告一致

- **WHEN** 同一配置分别通过工具、控制面与命令行执行
- **THEN** 三者给出的新增、更新、未变、远端多出计数相同

#### Scenario: 命令行默认只读

- **WHEN** 以命令行运行且未显式要求执行
- **THEN** 只输出报告，不发出任何上传请求
