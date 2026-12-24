# 配置说明（Configuration）

> 有哪些配置项、写在哪里、默认值是多少，以及数据存在哪些表里。
>
> 指令用法见 [COMMANDS.md](./COMMANDS.md)，部署与排障见 [OPERATIONS.md](./OPERATIONS.md)。

## 目录

- [配置写在哪里](#配置写在哪里)
- [官方机器人](#官方机器人)
- [限流与重连](#限流与重连)
- [初始超级管理员](#初始超级管理员)
- [班级库](#班级库)
- [数据库](#数据库)
- [日志](#日志)
- [系统配置（热改项，/config）](#系统配置热改项config)
- [管理后台与管理 API](#管理后台与管理-api)
- [预留配置](#预留配置)
- [安全提醒](#安全提醒)

## 配置写在哪里

| | 核心项 | 热改项 |
|---|---|---|
| 写在哪 | `.env` 或系统环境变量 | 数据库（`platform_settings` 表） |
| 包括 | 密钥、数据库、初始超管、事件通道与监听口、日志、本地路径 | 保留期、各种周期、部署监测、定时发言、后台会话与限流 |
| 怎么改 | 改文件后**重启** | 私信 `/config set <项> <值>`，或管理后台「配置」页，**立即生效** |

```bash
cp .env.example .env
# 编辑 .env：只填核心项
```

- 程序读取**当前工作目录**下的 `.env`；系统环境变量已有同名值时，以系统环境变量为准；
- 热改项写进 `.env` 只在升级后第一次启动时导入一次，之后改文件不再生效（ADR-0066），搬迁步骤见
  [OPERATIONS.md](./OPERATIONS.md#配置搬家env--系统配置)；
- `.env.example` 是模板，会进仓库、也会随发布上传到服务器，**不要往里填真实凭据或域名**。

## 官方机器人

| 变量 | 必填 | 说明 |
|---|---|---|
| `QQ_BOT_APP_ID` | 是 | QQ 开放平台机器人 AppID |
| `QQ_BOT_CLIENT_SECRET` | 是 | 机器人 Client Secret |
| `QQ_BOT_TOKEN` | 否 | 已有人工 token；填写后不再自动获取与刷新 |
| `QQ_BOT_SANDBOX` | 否 | 是否使用沙箱环境，默认 `false` |
| `QQ_BOT_CACHE_FILE` | 否 | access token 与网关地址缓存文件，默认 `data/qq-bot-cache.json`；留空则只用内存缓存 |
| `EVENT_MODE` | 否 | 事件通道：`websocket`（默认，官方长连接，无需公网入口）/ `webhook`（官方回调推送到本服务）；**二选一**，同时开会重复消费事件 |
| `WEBHOOK_PORT` | 否 | 仅 webhook 模式：监听端口，默认 `3000`（`.env.example` 里示例写的是 `8786`，以你实际填的为准）；通常由反向代理把 443 转发到这里 |
| `WEBHOOK_HOST` | 否 | 仅 webhook 模式：监听地址，默认 `127.0.0.1`（只让本机反代访问）；确需直接暴露才用 `0.0.0.0` |
| `WEBHOOK_PATH` | 否 | 仅 webhook 模式：回调路径，默认 `/webhook/qq`，**必须与开放平台后台填写的一致** |
| `WEBHOOK_SECRET` | 否 | 仅 webhook 模式：回调签名密钥（派生 Ed25519 密钥对）；**留空或写 `WEBHOOK_SECRET=` 都会回落到 `QQ_BOT_CLIENT_SECRET`**（空字符串不会「卡住」回落） |

## 限流与重连

官方 `/gateway` 接口限频非常严格（实测约每个时间窗口 2 次），access token 与消息发送也有频控。项目内置以下保护：

**access token**
- 内存缓存 → 磁盘缓存（`QQ_BOT_CACHE_FILE`）→ 真正请求，默认提前 60 秒视为过期才刷新；
- 并发获取会复用同一个请求；
- 服务端返回 401 时自动作废缓存并刷新重试一次（`QQ_BOT_TOKEN` 显式指定时不自动刷新）。

**网关地址**
- `/gateway` 返回的地址会缓存到内存与磁盘，重连时直接复用，不再请求接口；
- 只有在「从未成功连接且连续失败达到阈值」时才会丢弃缓存重新获取；
- 命中限流后进入 60 秒冷却，冷却期内不再发请求。

**重连**
- 自动重连采用指数退避 + 抖动：1s 起，1.8 倍增长，上限 60s；
- 命中限流时改用 120s 长冷却；
- `onReconnect` 会写日志：`gateway reconnect scheduled { attempt, delayMs, reason, rateLimited }`。

**出站消息**
- 任意两条出站消息的开始时间至少隔 400ms，同时等 QQ 回应的最多 5 条；
- 发给同一个群或同一个人的回复逐条发；主动消息（通知、定时发言等）全部排一队逐条发，不耽误回复（ADR-0109）；
- 命中 22009（消息频率限制）后按 5 秒冷却重试，最多 3 次；
- 被动回复配额在发送前拦截：单聊同一 `msg_id` 最多 5 次，群聊被动回复有效期 5 分钟；
  超限时抛出 `err_code=22009` 的错误并记录 `passive reply quota exhausted` 日志，不会发出无效请求；
- 回复发送失败（限流、配额耗尽、网络错误）只写日志，不会让事件处理链异常，也不影响后续事件；
- 单个事件处理抛错只记录日志并触发 `onError`，WebSocket 连接保持。

排查命令：

```bash
# 看是否在反复请求 /gateway（正常情况下只有首次启动出现）
rg '"url":"https://api.bot.qq.com/gateway"' logs/qq-group-ops.log

# 看限流冷却与重连调度
rg 'cooling down|scheduling reconnect|rate limited' logs/qq-group-ops.log
```

### 不带 @ 的群消息

机器人同时订阅了 `GROUP_AT_MESSAGE_CREATE` 与 `GROUP_MESSAGE_CREATE`。后者要群管理员在机器人资料页开启「接收所有消息」才会推送。
排查时运行 `pnpm dev`，看日志有没有 `dispatch {"eventType":"GROUP_MESSAGE_CREATE",...}`，或在群里发 `/status` 看「全量消息模式」。
群里哪些消息会得到回复见 [COMMANDS.md](./COMMANDS.md#群里什么消息会被响应)。

## 初始超级管理员

| 变量 | 必填 | 说明 |
|---|---|---|
| `ADMIN_USER_IDS` | 否 | 初始全局超管的 userId（官方 OpenID / member_openid），逗号分隔，**不是 QQ 号** |

- 只在数据库里没有任何**全局**超管时写入一次，之后以数据库为准；
- 从这里删掉某人**不会**撤销权限，要用 `/perm revoke super`；
- 角色与授权指令见 [COMMANDS.md](./COMMANDS.md#角色与权限)。

## 班级库

入群审核、个人资料和活动限制用到的班级、专业、学院来自班级索引。生成方法与匹配规则见 [COMMANDS.md](./COMMANDS.md#班级--专业库)。

| 变量 | 必填 | 说明 |
|---|---|---|
| `CLASS_INDEX_FILE` | 否 | 班级索引文件路径，默认 `data/class-index.json` |
| `CLASS_RAW_FILE` | 否 | 仅 `pnpm class:index` 使用：原始教务导出 JSON，默认 `data/class.json` |
| `CLASS_INDEX_YEARS` | 否 | 仅 `pnpm class:index` 使用：保留的年级范围，默认 `2022-2026`（也接受 `22-26`） |
| `CLASS_INDEX_SQLITE_FILE` | 否 | 仅 `pnpm class:index` 使用：SQLite 产物路径，默认 `data/class-index.sqlite`；设 `-` 跳过 |

```bash
pnpm class:index
# 等价于：
CLASS_RAW_FILE=data/class.json CLASS_INDEX_FILE=data/class-index.json \
  CLASS_INDEX_SQLITE_FILE=data/class-index.sqlite CLASS_INDEX_YEARS=22-26 \
  node scripts/build-class-index.mjs
```

## 数据库

默认 **SQLite**，不需要任何额外配置：

```bash
pnpm dev        # 直接可用，数据写入 data/qq-group-ops.db
```

| 变量 | 必填 | 说明 |
|---|---|---|
| `DATABASE_URL` | 否 | 留空 = SQLite；`postgres://…` = PostgreSQL；`sqlite:…` = 指定 SQLite 文件；`memory` / `sqlite::memory:` = 纯内存 |
| `SQLITE_PATH` | 否 | SQLite 文件路径，默认 `data/qq-group-ops.db` |

示例：

```env
# 默认：SQLite 文件
SQLITE_PATH=data/qq-group-ops.db

# 可选：切换到 PostgreSQL（本地可先执行 pnpm db:up）
# DATABASE_URL=postgres://qqbot:change-me@localhost:5432/qq_group_ops
# POSTGRES_PASSWORD=change-me

# 可选：纯内存模式，重启即丢，仅调试
# DATABASE_URL=memory
```

本地启动 PostgreSQL（可选）：

```bash
pnpm db:up     # docker compose --profile postgres up -d db
```

切换数据库不会自动迁移历史数据；SQLite 与 PostgreSQL 的数据文件/库需要各自备份。

启动时会自动执行 `src/infra/db/schema.ts` 中的建表与升级语句，老库不用手工改表。

| 表 | 内容 |
|---|---|
| `identity_bindings` | OpenID ↔ QQ 号 / 群号 |
| `short_codes` | 随机短码 → 内部 id |
| `permission_grants` | 全局超管 / 本群超管 / 群管理员 / 审核员授权 |
| `group_configs`、`group_keywords`、`group_settings` | 群规则与全局规则，见下；`group_settings` 还存各群的定时发言任务 |
| `rule_changes` | 规则改动记录：谁、什么时候、每个字段改动前后的值 |
| `group_message_modes` | 各群的「全量消息模式」 |
| `join_requests` | 入群申请与审批结果 |
| `punishment_records`、`appeal_records` | 处罚记录、申诉 |
| `blacklist_entries` | 本群与全局黑名单 |
| `audit_records` | 审计记录 |
| `user_profiles`、`class_aliases` | 个人资料、班级 / 学院 / 专业别名 |
| `activities`、`activity_details`、`activity_settings`、`activity_groups` | 活动本体、短码与限制、扩展设置、绑定群 |
| `activity_registrations`、`activity_waitlist`、`activity_answers` | 报名、候补、附加问题的答案 |
| `group_member_changes` | 成员进群、离群记录 |
| `join_lists` | 入群名单：每群一份，只有姓名和班级，到期自动删除 |
| `polls`、`poll_votes` | 群投票、选票 |
| `collect_forms`、`collect_form_submissions` | 信息收集表、填写内容 |
| `feedback_tickets` | 举报和意见 |
| `activity_notifications`、`activity_subscriptions` | 活动通知去重与每日计数、旧版活动订阅 |
| `notification_subscriptions`、`notification_deliveries` | 通知订阅、投递记录 |
| `private_faqs` | 私信常见问答（全平台一份） |
| `menu_deliveries` | 私信首次菜单的去重 |
| `platform_settings` | 热改项的覆盖值 |
| `admin_api_tokens` | 后台一次性登录令牌（只存哈希） |

写入策略：

- 读走内存，写操作同步更新内存并进入顺序写队列（`WriteQueue`），在**回复用户前**和**进程退出前**落库；
- 单个写入失败只记错误日志并计数，不会中断后续写入，条数可在 `/status proc` 看到；
- 审计记录与入群申请启动时全量载入内存，请用 `auditLogRetentionDays` 控制规模。

### 群规则怎么存

- 关键词、警告文案、开关、禁言时长在 `group_configs` + `group_keywords`；其余字段在 `group_settings` 键值表，新增字段不用改表结构；
- 全局规则用 `group_id = __default__` 存在同样的表里，**只存显式设置过的字段**（ADR-0072）；
- 生效值按字段合并：群里设过的 > 全局规则 > 内置默认。「恢复继承」就是删掉对应字段的覆盖；
- 时段规则（字段 `schedules`）只在判断时临时换掉生效值，不改写上面这些；群里单独设置过的项不受全局时段影响；
- 开发时新增规则字段，必须登记到 `src/modules/rules/groupConfig.ts` 的可持久化字段里，漏了 `test/groupConfig.test.ts` 会失败。

### 两种数据库的取舍

| | SQLite（默认） | PostgreSQL（可选） |
|---|---|---|
| 部署 | 零依赖，单文件 | 需要数据库服务 |
| 适用 | 单进程、单群或中小规模 | 数据量大、已有 PostgreSQL 运维条件；**仍然只能跑一个机器人进程** |
| 备份 | 复制 `data/` 目录（建议先停进程） | `pg_dump` |
| 要求 | Node.js 24+（`node:sqlite`） | 任意受支持 Node.js + `pg` |

## 日志

| 变量 | 必填 | 说明 |
|---|---|---|
| `LOG_LEVEL` | 否 | `debug` / `info` / `warn` / `error`，默认 `info` |
| `LOG_FILE` | 否 | 日志文件路径，默认 `logs/qq-group-ops.log`；设为空字符串可关闭文件日志 |
| `LOG_CONSOLE` | 否 | 是否输出到控制台，默认 `true` |
| `LOG_COLOR` | 否 | `auto` / `always` / `never`，默认 `auto` |

`pnpm dev` 会默认使用 `debug` 级别，便于开发调试。生产环境建议使用 `info` 或 `warn`。

彩色显示规则：

- `auto`：仅当标准输出是 TTY 且终端支持 ANSI 时着色；尊重 `NO_COLOR` 和 `FORCE_COLOR`
- `always`：始终输出 ANSI 颜色
- `never`：始终纯文本
- 文件日志始终为 JSON Lines，不包含 ANSI 颜色

## 系统配置（热改项，`/config`）

这些项**不读 `.env`**（除了唯一的核心项 `displayTimezone`）：默认值在代码里，当前生效值存在库里的
`platform_settings` 表。改法有两个，都**立即生效、不用重启**：

```text
（私信机器人，全局超管）
/config                    面板：每项「当前值 + 来源（内置默认 / .env 默认 / 已覆盖）」
/config set <项> <值>       改一项（非法值会被拒绝，不改库也不改内存）
/config clear <项>          回落到启动默认值（`displayTimezone` 回落的是 `.env` 里的值）

（管理后台 →「配置」页，同样的存储与校验）
```

| 项（`/config set` 的名字） | 默认值 | 说明 |
|---|---|---|
| `rawMessageRetentionDays` | `0` | **平台默认的**消息原文保留天数：`-1` = 永久保留、`0` = 不保存、正整数 = 天数。单个群可用 `/rules set rawMessageRetentionDays <天数>` 覆盖（群没设过才用这里的默认值，见下方说明） |
| `auditLogRetentionDays` | `180` | 审计记录保留天数；`-1` = 永久保留、`0` = 不清理（同义，推荐用 -1） |
| `joinRequestTtlDays` | `7` | 待审批入群申请有效期（天）；超过即标记 `expired`（不删数据，`/whois` 可追溯）；`0` / `-1` = 不自动过期 |
| `menuFirstPush` | `persistent` | 私信首次交互主菜单的记录方式：`persistent`（入库去重）/ `memory`（只记内存；`pnpm dev` 的启动默认值） |
| `activityNotifyDailyLimit` | `3` | **活动通知**每人每日上限；非负整数，`0` = 不限制 |
| `activityNotifyRatePerSecond` | `5` | **活动通知**令牌桶速率（条/秒）；`0` = 不限制。桶容量按速率向上取整，桶空时**排队等待**下一个令牌（不丢通知） |
| `activityStatsFontUrl` | Noto Sans SC 官方地址 | 统计图片的中文字体下载地址（系统字体都没有时才用）；留空 = 只用系统字体 |
| `appealHoldMinutes` | `15` | **申诉值班**单人持有时间（分钟）；`0` = 不自动转派。申诉默认通知**所有管理员**（群管理员 / 本群超管 / 全局超管），**审核员之间轮单**（一次只通知一位），超时未处理转给下一位 |
| `scanIntervalMs` | `60000` | **统一扫描周期**（毫秒）。全项目只跑一个定时器：保留清理 / 活动提醒 / 申诉轮转 / 待审批 TTL / 部署监测都由它驱动；保留清理仍按 24 小时节拍。`0` = **关闭所有周期任务**（统一总开关） |
| `autoRestartOnDeploy` | 开 | 发现新版本后，到点**是否自动应用并重启**。关掉后仍会私信超管「发现新版本」，只是不自动动手：包会留在 `incoming/` 等着，可以点卡片上的「立即应用」，或重新打开开关。要彻底关闭监测请把 `deployCheckIntervalMs` 设为 `0`。流程见 [OPERATIONS.md](./OPERATIONS.md) |
| `deployRestartDelayMinutes` | `10` | **部署宽限期**（分钟），两条部署路径共用：包模式 = 产物包校验通过、先提醒超管，等这么久才**替换产物 + 重启**（ADR-0065 后续修正）；逐文件模式 = 发现磁盘版本变了、先提醒，等这么久才重启。`0` = 通知卡发出后当轮就动手（**仍会先发卡**） |
| `deployCheckIntervalMs` | `60000` | 部署监测的扫描间隔（毫秒）；`0` = 关闭监测。包安装器（`DeployInstaller`，扫 `incoming/`）也挂在这条节拍上。**要求机器人的工作目录 = 部署目录**（`incoming/` 在它下面），否则读不到新版本 |
| `joinSyncIntervalMs` | `600000` | 入群申请**对账**周期（毫秒，默认 10 分钟）；`0` = 关闭（只在 `/sync` 时对账） |
| `scheduledAnnounceEnabled` | 关 | 定时发言**总开关**（见 `/announce` 一节） |
| `scheduledAnnounceHourlyLimit` | `6` | 定时发言**每群每小时上限**；`0` = 不限制 |
| `mentionEveryoneEnabled` | 关 | 活动和定时发言能不能 **@全体成员**。先用 `/testat all` 在群里试通再开；开了之后仍要在每个活动、每条定时发言里单独打开，每群每天 1 次 |
| `dbBackupIntervalHours` | `24` | SQLite **定时备份**的间隔（小时，最大 720）；`0` = 关闭。PostgreSQL 不由机器人备份。见 [OPERATIONS.md](./OPERATIONS.md)「备份与恢复（SQLite）」 |
| `dbBackupKeep` | `7` | 定时备份保留最近几份（1–365） |
| `newcomerGuideEnabled` | 关 | 有人加机器人好友、把机器人拉进群时，私信对方接下来怎么用（ADR-0110） |
| `digestHour` | `9` | 每日 / 每周小结几点发（0–23，按 `displayTimezone`）。谁收由各人在 `/notify` 里订阅 |
| `adminApiSessionTtlMinutes` | `720` | 管理后台会话滑动过期（分钟） |
| `adminApiTokenTtlMinutes` | `10` | 管理后台一次性登录令牌有效期（分钟） |
| `adminApiRateLimitPerMinute` | `60` | 管理后台每会话每分钟请求上限；`0` = 不限 |
| `adminApiGroupLogin` | 开 | 本群超管、群管理员、审核员能不能登录管理后台。他们只能看到和处理自己的群；关掉后只剩全局超管，已登录的人立即失效 |
| `displayTimezone` | `Asia/Shanghai` | 展示时区。**唯一还从 `.env` 读启动默认值的项**（`TZ`：日志时间在连库之前就要用）；`/config clear` 回落的是 `.env` 里的值 |

### 权限、来源与限制

- **权限**：仅**全局超管**、只在**私信**里（群里发会被拒，避免当众改全局配置）；
  每次改动写审计（平台级动作，`groupId` 为空，action `platform_config_set` / `platform_config_clear`）；
- **来源**有三种（页面「来源」列直接写出来）：**内置默认**（代码里的默认值）/
  **`.env` 默认**（只有 `displayTimezone` 这一项）/ **后台 / `/config` 覆盖**（已经存在库里）；
- **覆盖面**：库里的覆盖值读不出来（手改坏 / 老版本写坏）时**只退回内置默认**，并在面板上列出来 ——
  配置读不出来不该拦住启动；
- **`.env` 的旧值**：升级到 0.29.0 后的第一次启动会导入一次并私信超管（哪几项被导入 / 哪几项与
  默认值相同 / 哪几项被跳过），导入后这些键在 `.env` 里就**没有作用了**。搬迁与备份见
  [OPERATIONS.md](./OPERATIONS.md)「配置搬家」；
- **只能改 `.env` 并重启（核心项）**：QQ 凭据 / `EVENT_MODE` / `WEBHOOK_*` /
  `DATABASE_URL` / `SQLITE_PATH` / `LOG_*` / `CLASS_INDEX_FILE` / `QQ_BOT_CACHE_FILE` /
  `ADMIN_USER_IDS` / `ADMIN_API_*`（开关 · 监听口 · 密钥 · 公开地址 · 白名单 · 机器令牌）。

> **申诉派发口径**：管理员全部通知是为了"必须有人知道"；审核员轮单是为了不打扰所有人。
> 处理完成后，`ModerationNotifier.notifyAppealHandled` 会把结果同步给其余订阅者（脚本同步卡），
> 并且申诉人本人会收到通过 / 驳回的结果私信。值班记录是内存态：进程重启后会从第一位审核员重新开始，
> 投递去重键带 `attempt`，所以不会把同一张卡重复推给同一个人。

`activityNotifyDailyLimit` 的用途：活动发布 / 变更 / 取消 / 递补的通知走**主动私信**，
而官方对主动消息有限额（单用户每天 1000 条、单关系 20 qpm、未认证机器人 5 qps & 30 qpm），
用户还可以在 QQ 客户端关闭「允许主动发送」。因此活动通知在 `activity_notifications` 里
按 `(活动, 用户, 类型)` **去重**，并用这个变量做**每人每天封顶**；超过上限只记 warn 日志、不再发送
（活动本身的状态不受影响）。

`activityNotifyRatePerSecond` 是**平滑发送速率**的令牌桶：一次活动变更可能有几十个接收人，
逐条串行发送时用它限速，避免瞬间打满官方 qps；桶空时该条通知会等待（`waitedMs` 记 debug 日志），
而不是被丢掉。它只作用于活动通知，入群申请推送不受影响。

清理行为（`RetentionService`）：

- 启动时执行一次，之后每 24 小时执行一次；
- 删除早于 `auditLogRetentionDays` 的审计记录；
- 删除早于同一保留期、且**已审批**的入群申请；未过期的待审批申请不清理；
- `/sync` 会与官方列表对账：官方已不再返回、且已存在超过 1 小时的本地待审批也标记为过期；
- 待审批申请的过期检查不按 24 小时，而是每轮扫描和每次查询 `/pending` 时都做；
- 清理同时作用于内存缓存与数据库，避免启动全量载入导致内存无限增长。

`rawMessageRetentionDays` 是**平台默认的**原文保留期（`/config` 里可热改）：`-1` = 永久保留、
默认 `0` 表示不落库（隐私优先，只保存审核结果与规则命中信息）；设为 `3–7` 后，关键词 / 正则命中的消息会以
**单行 + 截断 ≤200 字**存进 `punishment_records.message_excerpt`，只用于审核员与当事人本人的**私信卡片**
（群里那张「处罚通知」不带原文、也不写命中的具体规则）。

保留期是**按群生效**的：某群 `/rules set rawMessageRetentionDays 7`（或全局默认规则
`/rules set all rawMessageRetentionDays 7`）之后，该群按自己的天数清；**没设过的群才用这个平台默认值**。
到期由 `RetentionService` **按群分别只清原文**，处罚记录本身仍按 `auditLogRetentionDays` 保留
（`0` / `-1` 的群不清）。

`activityStatsFontUrl` 只影响活动统计图片：系统已有中文字体（Windows 雅黑 / Linux Noto CJK 等）时
根本不会请求它；下载成功的字体会缓存到 `data/fonts/activity-stats.otf`（`data/` 已 gitignore，
**不随包提交**），重启后直接复用。字体与 `@napi-rs/canvas` 都拿不到时统计图降级为文字统计卡，
**不会影响启动或活动本身**（清理行为同样不碰字体缓存）。

合规建议见 [DATA-COMPLIANCE.md](DATA-COMPLIANCE.md)。

## 管理后台与管理 API

默认关闭；开启后是**机器人进程内的第二个回环监听口**（默认 `127.0.0.1:8787`，不占 webhook 端口，
也不需要第二个进程单元）。认证是「机器人私信一次性令牌 + 会话 cookie」，监听口与密钥只用 `.env` 配置、
**不进 `/config` 热改**（核心安全项）。`pnpm admin:api` 是只读巡检入口（写端点回 503）。
设计见 [ADMIN-API.md](./ADMIN-API.md)，部署与排障见 [OPERATIONS.md](./OPERATIONS.md)。

| 变量 | 必填 | 说明 |
|---|---|---|
| `ADMIN_API_ENABLED` | 否 | 默认 `false`：不监听任何端口。设 `true` 才启动 |
| `ADMIN_API_HOST` | 否 | 监听地址，默认 `127.0.0.1`（**只给本机反代**）；要对外必须显式改并挂 TLS |
| `ADMIN_API_PORT` | 否 | 监听端口，默认 `8787` |
| `ADMIN_API_SESSION_SECRET` | 开启时必填 | 会话 cookie 的 HMAC 密钥，**≥32 字符**；缺了直接拒绝启动（fail-closed） |
| `ADMIN_API_COOKIE_SECURE` | 否 | 反代终止 TLS 时设 `true`（cookie 加 `Secure`） |
| `ADMIN_API_PUBLIC_BASE_URL` | 否 | 浏览器能访问到的地址，用于拼登录链接；留空则 `/admin login` 只给令牌、需手工粘贴 |
| `ADMIN_API_ALLOWED_OPENIDS` | 否 | 额外白名单（逗号分隔）；留空 = 有权限的人都能签发令牌（全局超管；`adminApiGroupLogin` 开着时还有各群审核员及以上） |
| `ADMIN_API_TOKENS` | 否 | **机器调用令牌**（与一次性登录令牌分开）：`token:scope1\|scope2[@到期ISO时间]`，多个用逗号分隔；`scope` 可以是 `read` / `write` / `*`，也可以按域写（如 `read:audit`），完整列表见 [ADMIN-API.md](./ADMIN-API.md)；请求带 `Authorization: Bearer <token>`，按方法校验 scope，**不需要 CSRF 头**（不涉及 cookie） |
| `ADMIN_API_WEB_DIR` | 否 | 管理后台网页静态资源目录，默认 `web/dist`：**由管理 API 自己托管**（`/`、`/login` 等页面 + SPA 回退），于是「整个域名反代到 8787」就够了；目录不存在时自动跳过（接口不受影响）。想改由 nginx 托管就设成空值 |

**会话有效期 / 令牌有效期 / 每会话限流 / 群管理员能否登录**这四项**不在上表**：它们是热改项
（`adminApiSessionTtlMinutes` / `adminApiTokenTtlMinutes` / `adminApiRateLimitPerMinute` /
`adminApiGroupLogin`，见「系统配置（热改项）」一节）—— 改完**立即生效**（会话按新的 TTL 判定、限流按新上限算），
`.env` 里的旧键（`ADMIN_API_SESSION_TTL_MINUTES` 等）只在升级后的第一次启动被导入一次。

生成会话密钥：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

登录链路：管理员私信机器人 `/admin login`（或服务器上 `pnpm admin:token`）→ 拿到一次性令牌 →
浏览器打开 `<PUBLIC_BASE_URL>/login?token=…` → 兑换后种 `HttpOnly + SameSite=Strict` 会话 cookie。
令牌**只存 `sha256`**、一次性、过期即失效；写操作还要带 `X-Admin-Request: 1`（CSRF）。

## 预留配置

以下变量尚未被当前代码读取，仅作为后续阶段参考：

- 内容安全 API：`CONTENT_MODERATION_PROVIDER`、`CONTENT_MODERATION_API_KEY`
- AI 辅助：`LLM_PROVIDER`、`LLM_API_KEY`、`LLM_MODEL`

## 安全提醒

- 不要提交 `.env`。
- 不要把 AppID、Client Secret、Token、数据库密码发到 Issue 或日志中。
- 生产环境建议使用 Docker secrets 或部署平台的密钥管理。
- 热改项存在数据库里，**不包含任何凭据**：能改配置（`/config`、后台「配置」页、`write:settings`
  机器令牌）不等于能拿到密钥 —— 密钥类永远只在 `.env` 里、也永不通过接口回传（见
  [ADMIN-API.md](./ADMIN-API.md)）。
