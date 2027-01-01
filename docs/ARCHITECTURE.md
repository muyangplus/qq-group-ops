# 架构设计

代码怎么分层、模块之间能引用谁、关键选择的理由。改代码结构或新增模块前先读。
依赖方向由 `test/architecture.test.ts` 检查。开发步骤见[开发指南](./DEVELOPMENT.md)，配置见[配置说明](./CONFIGURATION.md)。

## 目录

- [设计原则](#设计原则)
- [技术栈](#技术栈)
- [分层](#分层)
- [功能模块](#功能模块)
- [一条消息怎么走](#一条消息怎么走)
- [关键决策](#关键决策)
- [官方能力的边界](#官方能力的边界)

## 设计原则

1. **仅使用官方 API**：不引入任何个人号协议端。
2. **按功能分模块**：一个功能的服务、仓储、指令、回调都在同一个目录里，改一个功能只动一个目录。
3. **依赖单向**：分层自上而下引用，模块之间按固定顺序引用，不允许成环。
4. **显式依赖**：模块在自己的 `context.ts` 里列出需要什么，由 `app/` 注入，没有全局上下文。
5. **业务逻辑可测试**：不连 QQ 平台、不连数据库也能单元测试。
6. **数据最小化**：默认不保存消息原文；审计日志使用内部 ID。

## 技术栈

| 组件 | 选型 |
|---|---|
| 运行时 | Node.js 24 以上（内置 `node:sqlite`）、TypeScript、pnpm |
| 服务端 | Fastify；原生 `fetch` 与 WebSocket 接官方接口 |
| 数据库 | SQLite（默认）或 PostgreSQL 16（可选） |
| 管理后台网页 | Vite、Vue 3、TypeScript、Tailwind CSS 3，在 `web/`，独立依赖 |
| 测试 | Vitest |
| 部署 | GitHub Actions 打包发布，或 Docker Compose |

## 分层

```text
main.ts / dev.ts            进程入口
   │
app/                        装配：建服务、列模块、接网关、启动与关闭
   │
adminApi/                   管理 API（同进程回环监听口 + 只读巡检进程）
   │
modules/<功能>/             业务功能
   │
bot/                        机器人交互框架：模块契约、指令路由、回调路由、卡片、富消息
   │
infra/                      外部世界：qq/（官方接口与网关）、db/（SQLite / PostgreSQL）、download/（按线路从 GitHub 下载）
   │
kernel/                     与业务无关的基础：事件类型、日志、配置、枚举、模块健康、定时器
```

管理后台网页在 `web/`，是独立的 Vite + Vue 3 项目，只通过管理 API 的 HTTP 接口与后端交互，不引用 `src/`。

只能引用同层或更低层。下层需要上层能力时，在下层声明一个最小接口，由 `app/` 注入实现。

## 功能模块

顺序就是依赖方向：每个模块只能引用排在它**前面**的模块。

| 模块 | 职责 | 指令 |
|---|---|---|
| `permissions` | 全局 / 本群角色与档位判定 | `/perm` `/myperm` |
| `identity` | 官方 ID 与 QQ号、群号的对应关系，短码、展示名、目标解析 | `/bind` |
| `profile` | 个人资料、班级别名、班级库 | `/profile` `/alias` |
| `audit` | 审计写入、查询、脱敏导出 | `/audit` `/export` |
| `settings` | 平台热配置、`.env` 一次性导入 | `/config` |
| `rules` | 群规则：全局默认 + 单群覆盖、全量消息模式 | `/rules` |
| `blacklist` | 黑名单（本群 / 全局） | `/blacklist` |
| `join` | 入群申请状态机、规则评估、审批、官方对账 | `/pending` `/approve` `/reject` `/sync` |
| `notifications` | 话题订阅、门槛、去重与私信投递 | `/notify` |
| `sanctions` | 处罚记录、卡片改处罚、申诉与派单 | `/punish` `/appeal` |
| `moderation` | 群消息审查：规则引擎与处置执行 | （由事件触发） |
| `activity` | 活动发布、报名、候补、通知、统计、导出 | `/activity` |
| `announcements` | 定时发言 | `/announce` |
| `digest` | 每日 / 每周小结 | 在 `/notify` 里订阅 |
| `polls` | 群投票 | `/vote` |
| `forms` | 信息收集表 | `/form` |
| `feedback` | 举报与意见箱 | `/report` `/feedback` |
| `privacy` | 个人数据导出 / 匿名化、保留期清理 | `/data` |
| `lookup` | 跨模块只读查询 | `/whois` |
| `faq` | 私信常见问答 | `/faq` |
| `guide` | 帮助、菜单、欢迎语、自检 | `/help` `/menu` `/test*` |
| `ops` | 状态、重启、停机、部署、备份、数据迁移 | `/status` `/restart` `/stop` `/start` `/migrate` |

### 模块目录长什么样

```text
modules/<功能>/
├── index.ts          createXxxModule(ctx)：声明指令（名字、别名、标题、闸门、绑定要求）
├── callbacks.ts      按钮回调（cb:<namespace>:…）
├── context.ts        本模块指令 / 回调需要的依赖（只列真正用到的）
├── *Commands.ts      指令与卡片
├── *Repository.ts    持久化
└── 其余 *.ts          领域服务与纯函数
```

`index.ts`、`callbacks.ts`、`context.ts`、`*Commands.ts` 是模块私有的，别的模块不能引用；
领域服务与类型可以被排在后面的模块引用。

## 一条消息怎么走

```text
官方网关（infra/qq） → QQEvent（kernel/events） → EventRouter（app）
   ├── 群消息：先判响应门槛（ADR-0074）→ 审查（moderation）
   ├── 指令：CommandRouter（bot）：查表 → 功能闸门 → 绑定检查 → 模块处理 → 卡片兜底
   ├── 按钮：CallbackRouter（bot）：先回包 → 功能闸门 → 模块渲染 → 发新卡片
   └── 入群申请：join 评估 → 需要人工时 notifications 推送
```

指令表、别名、卡片标题、功能闸门都来自各模块的声明；重名会在启动时直接报错。

卡片发送前，`bot/manualCommands.ts` 会把有等价指令的按钮换成「填入指令」，规则见[卡片标准](./CARD-STANDARD.md#1-按钮优先)（ADR-0116）。

## 关键决策

### 1. 为什么用 TypeScript 和自研的轻量核心

- TypeScript 提供类型安全，适合长期维护和多人协作。
- 自研轻量核心不绑定具体机器人框架，业务服务可以脱离 QQ 平台测试。
- 官方 API 接入层通过 `AsyncTransport` 抽象，生产使用 `fetch`，测试使用 fake transport。

### 2. 为什么自己写 `QQOfficialClient`

- 需要统一处理鉴权、重试、频率限制、错误码和测试替身。
- 官方 API 版本变化时，只需修改 client 和 endpoint 配置。
- 请求的形状以官方文档和真实环境测试为准，没确认的部分直接抛出错误。

### 3. 为什么默认 SQLite，同时支持 PostgreSQL

- 默认 SQLite（Node.js 24 内置 `node:sqlite`）：零配置、单文件，`pnpm dev` 开箱即用，适合单进程机器人。
- 可选 PostgreSQL 16：数据量大，或希望用现成的数据库备份与监控时使用。
- 不论哪种数据库，**机器人都只能运行一个实例**：状态缓存在内存里，两个进程会互相看不到对方的改动。
- 两种数据库共用同一套仓储 SQL：仓储按 PostgreSQL 风格书写（`$1` 占位符、`ON CONFLICT ... DO UPDATE`），由 `SqliteQueryable` 做方言转换，避免维护两套代码。
- 持久化采用「内存缓存 + 写穿透」：读路径同步走内存，写路径进入 `WriteQueue` 顺序落库，启动时全量载入。

### 4. 为什么默认不保存消息原文

- 群聊消息可能包含个人信息甚至敏感个人信息。
- 长期保存原文会显著增加合规和安全风险。
- 默认只保存审核结果、规则命中、操作人和时间；需要原文追溯时短期保留并自动删除。
- 实现：用 `/config set rawMessageRetentionDays <天数>` 或本群 `/rules set rawMessageRetentionDays <天数>` 开启后，
  只把**触发处罚的那条消息**（单行截断 ≤200 字）存进 `punishment_records.message_excerpt`，
  仅用于审核员 / 当事人的**私信卡片**（群里那张处罚通知不带原文，也不写命中的具体规则）；
  到期由 `RetentionService` 只清原文，处罚记录本身继续按热改项 `auditLogRetentionDays` 保留。

### 5. 为什么权限分成全局超管和本群超管

- 全局超管拥有平台级能力（`/perm`、`/rules all`、`/bind user|groupid`、`/whois`），对应 `ADMIN_USER_IDS` 与 `/perm grant super`。
- 本群超管（`/perm grant gsuper`）只在被授权的群内等价于 `super_admin`，用来把「这个群的负责人」和「平台运维」分开，避免群级管理员获得跨群能力。
- 角色全部手工配置：官方成员接口虽然返回 `member_role`（`owner`/`admin`/`member`），但属于内邀白名单能力（未开通返回 11253），因此不做自动映射（ADR-0029）。

## 官方能力的边界

已经确认的：

- 普通消息要能收到，需要群管理员在机器人资料页开启「接收所有消息」；没开启时只能收到 @ 机器人的消息。
- @全体成员：官方写法是 `<qqbot-at-everyone />`，要求机器人是群管理员，每群每个自然日 1 次。已接上但还没在真实群里验证，总开关默认关（ADR-0092）。
- `batch_remove_members`（移出群）与 `member_blacklist`（官方黑名单）只对白名单机器人开放，未开通返回 `11253`。加入官方黑名单要求目标不在群里，所以顺序是先移出、再拉黑。
- `restrict_chat_setting`（禁言）每分钟最多 60 次，最长 30 天。
- 审批接口 `approval_join_request` 与申请列表 `join_request_list` 的请求形状见 ADR-0025。

官方没有的（2026-12-24 查过接口索引，见 [TODO.md](../TODO.md) §3）：

- 文本和图片的内容安全接口。链接、群号和分享卡片改用本地规则拦（ADR-0087）。
- 好友申请、邀请机器人进群的审批接口。改成事后私信引导（ADR-0110）。
- 成员自己撤回消息的事件。
