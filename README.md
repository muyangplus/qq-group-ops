# QQ Group Ops

> 基于 QQ 官方开放平台 API 的开源 QQ 群管理与运营平台：群管理、审核、活动报名、信息导出。

## 项目状态

- 当前阶段：**Node.js / TypeScript 重写完成，官方 WebSocket 网关已鉴权成功，MVP 核心进行中**
- 已验证：官方 WebSocket 网关已收到 `Hello` 并完成 `READY` 鉴权。
- 技术路线：**仅使用 QQ 官方开放平台 API**，不使用 OneBot、NapCat、Lagrange 等个人号协议端。
- 已实现：配置、结构化调试日志（控制台 + 文件 + auto 彩色）、领域模型、规则引擎、审计日志、权限模型、权限自助查询、超管权限配置、OpenID ↔ QQ号/群号映射、全状态持久化（SQLite 默认 / PostgreSQL 可选：绑定关系、权限、审计、入群申请、群配置、全量消息模式、活动报名、推送订阅与投递记录）、数据保留清理（审计、已审批申请与推送投递，启动 + 每 24 小时）、动态权限帮助、私信指令、全量消息模式诊断、多群配置、入群审核状态机、入群审批调用官方接口（含自动通过）、官方申请同步（`/sync`）、关键词命中动作（撤回 / 禁言 / 移出 / 拉黑）、班级库驱动的入群审核规则（班级+姓名+正则、5 档决策模式、审核意见）、入群申请推送（`/notify` 订阅 + Markdown 卡片 + 快捷同意/拒绝按钮）、群配置关键词驱动的消息审核、`/rules set` 群规则配置、`/audit` 审计查询、官方禁言/踢人/黑名单接口（请求体已按官方文档核对）、事件路由、事件网关抽象、官方 WebSocket 协议网关（自动重连 + Resume 会话恢复 + 心跳 ACK 超时检测 + 指数退避 + 限流冷却）、官方事件映射器、原生 WebSocket 工厂、access token 与网关地址持久化缓存、出站消息节流与 22009 重试、被动回复配额拦截、401 自动刷新、事件与回复失败容错、`/test` 自检指令、运行时装配、数据库 schema/迁移/方言适配与全部仓储、管理员命令、活动报名、信息导出、官方 API 客户端与测试替身、个人资料（`/profile`：班级/学院/姓名/学号，支持智能识别）、班级别名表（`/alias`：习惯写法 → 规范名，profile 与入群审核共用）、活动模块（发布/报名/管理 + 卡片一键报名 + 学院/年级白黑名单）、关键词豁免（审核员及以上）。
- 事件通道（0.17.0）：**WebSocket（默认）与 Webhook 二选一**（`EVENT_MODE`）——Webhook 走 Fastify 回调 + 官方 Ed25519 验签（`X-Signature-Ed25519` / `X-Signature-Timestamp`，`op=13` 握手回签），先回 ACK 再按序处理；部署与排查见 [docs/OPERATIONS.md](docs/OPERATIONS.md)。
- 管理 API 与管理后台（0.23.0）：**机器人进程内的第二个回环监听口**（默认 `127.0.0.1:8787`，`ADMIN_API_ENABLED` 控制，随机器人起停、不占 webhook 端口），认证是「私信 `/admin login` 一次性令牌 + 会话 cookie」（令牌只存 `sha256`、一次性、默认 10 分钟 TTL，应急用 `pnpm admin:token`）；读端点有逐路由门槛（平台级要 240、群级按本群 120 起裁剪），写端点可完成**入群审批 / 改规则 / 活动开关 / 名单 CSV 导出**（本群 130 起，全部写审计）；配套 `web/` 管理前台（Vite + Vue 3 + TS，独立依赖、`pnpm web:dev|build`）有状态 / 待审批 / 审计 / 规则（提交前 diff）/ 活动五个页面。设计与运维见 [docs/ADMIN-API.md](docs/ADMIN-API.md)、[docs/OPERATIONS.md](docs/OPERATIONS.md)。
- 待实现：真实环境联调（`docs/REAL-MACHINE-RUN.md`）、内容安全与 AI 辅助（AI 相关按当前决定暂缓，见 TODO P3）。
- 审核与申诉（0.12.0）：**黑名单（本群 / 全局）**——入群审批最高优先级直接拒绝、已在群内踢出，本群黑名单同时调官方群拉黑接口；**处罚事件推送**——关键词实际处罚后私信推送给订阅者，卡片上可直接**解除处罚 / 改禁言时长 / 踢出 / 拉黑**；**申诉**——`/appeal` 或群内警告卡的「我要申诉」按钮，审核员在卡片上通过 / 驳回或调整处罚；处罚通知用 `/notify punish` 独立订阅（详见 [docs/COMMANDS.md](docs/COMMANDS.md)）。
- 交互菜单（§F2）：`/menu` 默认出**普通成员常用菜单**（帮助 / 我的资料 / 我的权限 / 活动 / 申诉）；管理 / 超管入口只在私信显示按钮，群里需手动 `/menu 管理`，**超管菜单仅限私信**；按钮即指令或回调、自动三级降级；空 `@机器人`、未知指令、私信首次交互都会回到常用菜单；**群里只有本群审核员（120）及以上会被响应**（成员消息「只审不回」，请走私信 —— ADR-0074）。
- 回调链路：新增 `INTERACTION (1<<26)` intent 与 `INTERACTION_CREATE` 事件处理，`/testmenu` 用回调按钮翻页（回包 `PUT /interactions/{id}` + 主动发送新一页；官方没有更新原卡片的能力，旧卡片会保留）。
- 卡片标准：**所有指令输出统一为菜单式卡片**（导航/查看/开关/枚举用回调自动完成、需要参数或不可逆的动作用指令按钮、列表用回调翻页 + `+页码` 降级）；**群内回复统一在卡片首行 @ 发起人**（§F1，发送层统一处理，`test` 模块豁免、私聊不加、纯文本降级通道不支持提及），规范见 [docs/CARD-STANDARD.md](docs/CARD-STANDARD.md)；已迁移 `/help`、`/status`、`/pending`、`/rules`、`/audit`、`/test`、`/sync`、`/approve`、`/reject`、`/notify`、`/punish`、`/appeal`、`/blacklist`，其余指令按批次迁移。
- 消息审核（§B1）：关键词之外支持**正则规则**（与关键词同一条处罚管道）与**用户白名单**；`/rules set regexRules|userWhitelist`、`/rules add|del regex|whitelist`；审核日志用 `/export audit [数量]` 导出（脱敏、只私信）。
- 规则菜单（§C）：`/rules` 为**概览卡 + 5 个子卡**（开关设置 / 入群审核 / 违规处理 / 关键词 / 名单筛选 / 更多设置），开关标签显示**当前状态**，每张子卡可「恢复本页继承」、概览可「恢复全部继承」；新增 `/rules add|del keyword` 逐条增删与 `/rules overrides` 覆盖率总览；全局规则卡与群规则同构（只影响未覆盖的群）。
- 定时发言（0.27.0）：`/announce` 让**每个群的群管理员**按**标准 cron 5 段**给自己群配机器人的定时发言（**默认关闭**：平台总开关 + 每条任务新建出来就是停用）；形态支持纯文本（能 @ 人）/ 卡片 / 正文引用块 / 自定义按钮，配置与查询都回**后五次执行时间**；同一任务同一分钟只发一次（重启不重发、错过的时间点不补发），每群每小时有上限，发送失败只私信配置者；管理后台有「定时发言」页（见 [ADR-0062](docs/DECISIONS.md) 与 [ADMIN-API.md](docs/ADMIN-API.md) 的 E1-t）。
- 待办与已知限制：[TODO.md](./TODO.md)（待澄清 / 已知限制 / 待真机验收 / 新功能待办的唯一入口）。
- 测试：Vitest，1500 余个测试（含端到端验收干跑；SQLite 与 PostgreSQL 方言均覆盖）。

## 技术栈

| 组件 | 选型 |
|---|---|
| 运行时 | Node.js 24+（内置 `node:sqlite`） |
| 语言 | TypeScript |
| 包管理器 | pnpm |
| 测试 | Vitest |
| 类型检查 | TypeScript `tsc --noEmit` |
| 构建 | TypeScript `tsc` |
| HTTP 客户端 | 原生 `fetch` + 可替换 transport |
| 管理前台 | Vite + Vue 3 + TypeScript + Tailwind CSS 3（`web/`，独立依赖，见 [ADMIN-API.md](docs/ADMIN-API.md)） |
| 数据库 | SQLite（默认，零配置）／ PostgreSQL 16（可选） |
| 部署 | Docker Compose |
| 许可证 | Apache-2.0 |

## 目标功能

### MVP

- 入群申请审核
- 关键词、正则与基础规则消息管理
- 违规消息处理（撤回能力以官方 API 实际权限为准）
- 操作日志与审计记录
- QQ 群/私聊指令审批与查询
- `/myperm` 权限自助查询
- `/perm` 超管权限配置
- `/help` 仅显示当前用户有权限执行的指令
- 私信指令支持（群管理指令需提供 `group_openid` 或已绑定群号）
- `/bind` 绑定 QQ号 / 群号
- 强制绑定 QQ 号和群号后才能使用（`/help`、`/bind`、`/appeal` 除外）
- 全部运行状态默认持久化到 SQLite 文件，进程重启后不丢失；可切换 PostgreSQL
- 支持直接用 QQ号 / 群号执行权限和群管理命令
- `/test` 机器人自检指令
- 多群统一默认配置 + 单群覆盖

### 非 @ 指令识别

群管理员需要在机器人资料页开启“接收所有消息”。开启后官方会推送 `GROUP_MESSAGE_CREATE`，机器人可以识别不带 `@` 的 `/` 指令。

机器人会记录 `GROUP_MSG_RECEIVE` / `GROUP_MSG_REJECT`，可以在群里发送 `/status` 查看：

```text
全量消息模式：all | at_only | unknown
```

- `all`：已开启，可识别非 @ 指令
- `at_only`：已关闭，只接收 @ 消息
- `unknown`：尚未收到开启/关闭事件

### 后续阶段

- Web 管理后台（脚手架已落地：`pnpm web:dev`；页面在做）
- 图片、文件与链接内容安全
- 加好友 / 群邀请审核
- 举报处理流程（申诉已在 0.12.0 实现）
- 活动报名：活动发布、报名收集、名单管理、统计（签到统计**已决定不做**）
- 信息导出：审核日志、报名名单、活动数据导出
- AI 辅助审核与入群理由判断
- 统计报表与自动化策略

## 非目标

- 不使用个人 QQ 号协议端。
- 不默认长期保存聊天原文。
- 不在官方能力未确认前实现依赖未确认能力的“硬承诺”。

## 权限模型（全局超管 / 本群超管）

权限分为两层，且都是**手工配置**的——不会根据 QQ 群主/管理员身份自动授予（官方成员接口目前是内邀白名单能力，普通机器人拿不到角色数据）。

| 角色 | 作用域 | 授予方式 |
|---|---|---|
| 全局超级管理员 | 全平台 | `ADMIN_USER_IDS` 种子，或 `/perm grant super <userId\|QQ号>` |
| 本群超级管理员 | 单个群 | `/perm grant gsuper [group_openid\|群号] <userId\|QQ号>` |
| 群管理员 | 单个群 | `/perm grant admin [group_openid\|群号] <userId\|QQ号>` |
| 审核员 | 单个群 | `/perm grant mod [group_openid\|群号] <userId\|QQ号>` |

能力对照：

| 能力 | 全局超管 | 本群超管 | 群管理员 | 审核员 |
|---|---|---|---|---|
| `/perm`、`/rules all`、`/bind user\|groupid`、`/whois`、`/alias`（平台级） | ✅ | ❌ | ❌ | ❌ |
| `/approve`、`/reject`、`/rules set`、`/bind group` | ✅ | ✅（仅本群） | ✅（仅本群） | ❌ |
| `/pending`、`/sync`、`/audit`、`/test`、`/rules`、`/status` | ✅ | ✅（仅本群） | ✅（仅本群） | ✅（仅本群） |
| `/punish`（处罚记录与卡片改处罚） | ✅ | ✅（仅本群） | ✅（仅本群） | ✅（仅本群） |
| `/blacklist`（本群黑名单） | ✅ | ✅（仅本群） | ✅（仅本群） | ✅（仅本群） |
| `/blacklist 全局`（全局黑名单） | ✅ | ❌ | ❌ | ❌ |
| `/appeal`（申诉自己的处罚） | ✅ | ✅ | ✅ | ✅ |
| `/profile`、`/activity join\|quit\|info\|subscribe`（个人能力） | ✅ | ✅ | ✅ | ✅ |
| `/activity create\|set\|open\|close\|cancel\|signups`（发布与管理活动） | ✅ | ✅（仅本群） | ✅（仅本群） | ❌ |
| `/announce`（定时发言，按群配置） | ✅ | ✅（仅本群） | ✅（仅本群） | ❌ |
| `cb:activity:*`（活动回调，renderer 内重新校验） | ✅ | ✅（仅本群） | ✅（仅本群） | ❌ |

```text
/myperm                                  # 查看自己的权限（含全局/本群超管标记）
/perm list                               # 查看全局超管 + 本群角色（需给群号或群内执行）
/perm grant gsuper 654321 123456789      # 私信：把 QQ 123456789 设为本群超管（654321 群）
/perm revoke gsuper 654321 123456789
/perm grant gsuper u4                    # 群内：把 u4 设为本群超管
```

要点：

- **本群超管只在自己群里是最高权限**：换个群就是普通成员，私信里也没有平台级能力；
- 每个群的角色单独配置、互不影响；
- 存储上本群超管复用 `permission_grants` 的 `scope='super_admin'` + 非空 `group_id`，**无需改表结构**；
- `ADMIN_USER_IDS` 只在数据库里没有任何**全局**超管时作为种子写入（只存在本群超管时仍会种子，避免全局超管被锁死）；
- 角色授权**不豁免**「先 `/bind qq`」的要求，被授权用户仍需先绑定自己的 QQ 号；
- **用户可见输出只显示解析号**：只要 QQ号/群号已绑定，`/pending`、`/sync`、推送卡片、`/audit`、`/status`、`/test`、`/perm list`、`/rules`、`/notify` 等输出都只显示 QQ号/群号，不再显示内部 `userId`/`group_openid`；未绑定时才回退显示内部 id（`/whois` 例外，它本身就是映射查询）。
- **关键词豁免**：**审核员及以上**（moderator / 群管理员 / 本群超管 / 全局超管）的消息不做关键词判断——不警告、不撤回、不处罚，也不写审计，只记 debug 日志；普通成员照常处理。
- **全局超管的私信体验**：私信里查看群指令帮助（`/help rules`、`/help approve`、`/help notify` 等）不受群上下文限制；私信直接发 `/rules` 等价于 `/rules all`（查看全局默认规则）。

## 配置（`.env` 与 `/config`）

```bash
cp .env.example .env      # 复制模板
# 只改「必填」那几项：QQ_BOT_APP_ID / QQ_BOT_CLIENT_SECRET / ADMIN_USER_IDS
pnpm install && pnpm start
```

其余项留空或默认即可跑起来（默认 SQLite，零配置；`pnpm dev` 本地开发、`pnpm start` 跑构建产物）。

配置分两类（口径见 [ADR-0066](docs/DECISIONS.md)）：

- **`.env`（核心项：改了要重启，或连库之前就要用）** —— 凭据 / 数据库与超管种子 / 事件通道与管理 API
  的监听口 / 日志与时区 / 本地路径。`.env.example` 里每一组都写了「为什么必须在这里」；
- **系统配置（热改项：改完立即生效、不用重启）** —— 保留期 / 各种周期 / 部署监测 / 定时发言 /
  管理后台会话·令牌·限流。**默认值在代码里、生效值存在库里**，全局超管私信 `/config`（或管理后台
  「配置」页）就能改。

怎么读 `.env.example`：

- `KEY=值` **未注释** = 生效项（值留空表示「必填」或「用默认值」，见该行上方注释）；
- `# KEY=值` **注释掉** = 可选项，需要时去掉行首的 `#` 再填（例如管理 API）；
- **热改项不要写进来**：`.env.example` 末尾列了它们的名字，写在 `.env` 里也只在下面说的「第一次启动」
  被导入一次；
- **不要写行尾注释**：`KEY=value  # 说明` 会把 `# 说明` 一起当成值。

`.env` 里**曾经**写过热改项（保留期、周期、定时发言开关之类）怎么办：不用管 —— 升级后的
**第一次启动**会把它们导入系统配置一次（保证行为不漂移），并私信超管告诉你导入/跳过了哪些；
之后这些键在 `.env` 里再改就**没有任何影响**了，想让某一项回到内置默认值就 `/config clear <项>`。
搬迁步骤、备份与回滚见 [docs/OPERATIONS.md](docs/OPERATIONS.md) 的「配置搬家」一节。

**真实值只写在 `.env` 里**：`.env.example` 是模板，会提交进仓库、也会随 CD 部署一起上传，所以它只放占位符与默认值。

逐项说明（取值 / 默认值 / 改完什么时候生效）见 [docs/CONFIGURATION.md](docs/CONFIGURATION.md)；
部署、反向代理、systemd / Docker Compose 与排障见 [docs/OPERATIONS.md](docs/OPERATIONS.md)。

## 文档

- [**快速开始 / 部署 / 排障**（含迎新晚会完整示例）](docs/OPERATIONS.md)
- [**指令参考**（`/help`、`/menu` 与全部指令用法）](docs/COMMANDS.md)
- [配置模板说明（环境变量逐项）](docs/CONFIGURATION.md)
- [卡片标准（所有指令输出规范）](docs/CARD-STANDARD.md)
- [架构设计](docs/ARCHITECTURE.md)
- [关键决策（ADR）](docs/DECISIONS.md)
- [开发指南](docs/DEVELOPMENT.md)
- [路线图](docs/ROADMAP.md)
- [真实环境验收清单](docs/ACCEPTANCE.md)
- [真机跑批手册（一次跑完 R2–R18 + 交付验证）](docs/REAL-MACHINE-RUN.md)
- [CD：打 tag 发 Release 自动发布到 FTP（含 GitHub 配置清单与安全审计）](docs/CD.md)
- [安全与依赖审计（频率 / 处置流程 / 检查清单）](docs/SECURITY.md)
- [管理 API 与管理后台设计（认证与运行形态对比 + 分阶段计划）](docs/ADMIN-API.md)
- [数据合规建议](docs/DATA-COMPLIANCE.md)
- [待办与已知限制](TODO.md)（待澄清 / 已知限制 / 待真机验收 / 新功能待办的唯一入口）
- [变更日志](CHANGELOG.md)

## 贡献

欢迎提交 Issue 和 Pull Request。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 安全

安全问题请参考 [SECURITY.md](SECURITY.md)。

## 许可证

[Apache-2.0](LICENSE)
