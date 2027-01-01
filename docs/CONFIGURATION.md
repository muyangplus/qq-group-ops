# 配置说明

中文 | [English](./en/CONFIGURATION.md)

有哪些配置项、写在哪里、默认值是多少，以及数据存在哪些表里。
指令用法见[指令参考](./COMMANDS.md)，部署与排障见[运维与部署](./OPERATIONS.md)。

## 目录

- [配置写在哪里](#配置写在哪里)
- [官方机器人](#官方机器人)
- [事件通道](#事件通道)
- [限流与重连](#限流与重连)
- [初始全局超管](#初始全局超管)
- [班级库](#班级库)
- [数据库](#数据库)
- [日志与时区](#日志与时区)
- [系统配置（热改项，`/config`）](#系统配置热改项config)
- [管理后台与管理 API](#管理后台与管理-api)
- [安全提醒](#安全提醒)

## 配置写在哪里

| | 核心项 | 热改项 |
|---|---|---|
| 写在哪 | `.env` 或系统环境变量 | 数据库 |
| 有哪些 | 密钥、数据库、初始全局超管、事件通道和监听口、日志、本地路径 | 保留期、各种周期、自动更新、定时发言、后台会话与限流 |
| 怎么改 | 改文件后**重启** | 私信 `/config set <项> <值>`，或后台「配置」页，**立即生效** |

```bash
cp .env.example .env
# 编辑 .env，只填核心项
```

- 程序读取**当前工作目录**下的 `.env`。系统环境变量里已有同名项时，以系统环境变量为准。
- 不要写行尾注释，`KEY=value # 说明` 会把说明当成值。
- `.env.example` 是模板，会进仓库，也会上传到服务器，**不要往里填真实凭据或域名**。
- 热改项写进 `.env` 不生效。从 0.29.0 以前的版本升级时例外，见[配置搬家](./OPERATIONS.md#配置搬家env--系统配置)。

## 官方机器人

| 变量 | 必填 | 说明 |
|---|---|---|
| `QQ_BOT_APP_ID` | 是 | QQ 开放平台的 AppID |
| `QQ_BOT_CLIENT_SECRET` | 是 | 机器人的 Client Secret |
| `QQ_BOT_TOKEN` | 否 | 已有的 access token。填了就不再自动获取和刷新 |
| `QQ_BOT_SANDBOX` | 否 | 是否用沙箱环境，默认 `false` |
| `QQ_BOT_CACHE_FILE` | 否 | access token 和网关地址的缓存文件，默认 `data/qq-bot-cache.json`；留空只缓存在内存 |

## 事件通道

机器人用哪种方式接收 QQ 消息，二选一。怎么选、怎么切换见[事件通道](./OPERATIONS.md#事件通道websocket-还是-webhook)。

| 变量 | 默认 | 说明 |
|---|---|---|
| `EVENT_MODE` | `websocket` | `websocket` 是长连接，不需要公网入口；`webhook` 由 QQ 推送到本服务 |
| `WEBHOOK_PORT` | `3000` | 监听端口。`.env.example` 里写的是 `8786` |
| `WEBHOOK_HOST` | `127.0.0.1` | 监听地址，默认只给本机的反向代理访问 |
| `WEBHOOK_PATH` | `/webhook/qq` | 回调路径，**必须和开放平台后台填的一致** |
| `WEBHOOK_SECRET` | 空 | 回调签名密钥。留空就用 `QQ_BOT_CLIENT_SECRET` |

后四项只在 `EVENT_MODE=webhook` 时有用。

### 不带 @ 的群消息

QQ 群管理员在机器人资料页开启「接收所有消息」后，机器人才收得到不带 @ 的群消息。
要确认有没有开启，在群里发 `/status` 看「全量消息模式」，或者看日志里有没有 `GROUP_MESSAGE_CREATE`。
收到之后哪些会得到回复，见[群里什么消息会被响应](./COMMANDS.md#群里什么消息会被响应)。

## 限流与重连

QQ 对获取网关地址、获取 access token 和发消息都有频率限制。程序内置了下面这些保护，不需要配置。

| 对象 | 做法 |
|---|---|
| access token | 先用内存和磁盘里的缓存，提前 60 秒刷新；QQ 返回 401 时刷新并重试一次 |
| 网关地址 | 缓存并在重连时复用；从来没连上过、又连续失败多次，才重新获取；被限流后 60 秒内不再请求 |
| 断线重连 | 从 1 秒开始逐次拉长，最长 60 秒；被限流时等 120 秒 |
| 发消息 | 两条之间至少隔 400 毫秒，同时等待 QQ 回应的最多 5 条 |
| 回复与通知 | 发给同一个群或同一个人的回复逐条发；通知和定时发言单独排队，不耽误回复（ADR-0109） |
| 发送被限频 | 等 5 秒重试，最多 3 次 |
| 回复次数 | 私信里同一条消息最多回 5 次；群里的回复 5 分钟内有效；超出后直接记日志，不再请求 QQ |

发送失败只写日志，不影响后面的消息。排查时看这两类日志：

```bash
# 是否在反复获取网关地址，正常只在首次启动时出现
grep '"url":"https://api.bot.qq.com/gateway"' logs/qq-group-ops.log

# 限流冷却和重连
grep -E 'cooling down|reconnect scheduled|rate limited' logs/qq-group-ops.log
```

## 初始全局超管

| 变量 | 必填 | 说明 |
|---|---|---|
| `ADMIN_USER_IDS` | 首次启动时必填 | 初始全局超管的官方 ID，多个用逗号分隔。**不是 QQ号** |

怎么取得自己的官方 ID：

1. 在 `.env` 里把 `LOG_LEVEL` 改成 `debug`，启动机器人；
2. 私信机器人任意一句话；
3. 在日志里找 `"type":"private_message"` 那一行，`userId` 的值就是你的官方 ID；
4. 把它填进 `ADMIN_USER_IDS`，`LOG_LEVEL` 改回 `info`，重启机器人。

- 只在数据库里没有任何全局超管时写入一次，之后以数据库为准。
- 从这里删掉某人**不会**撤销权限，要用 `/perm revoke super`。
- 角色与授权见[角色与权限](./COMMANDS.md#角色与权限)。

## 班级库

入群审核、个人资料和活动限制用到的班级、专业和学院，来自一份班级索引。识别规则见[班级库](./GROUP-RULES.md#班级库)。

| 变量 | 默认 | 说明 |
|---|---|---|
| `CLASS_INDEX_FILE` | `data/class-index.json` | 机器人读取的索引文件 |
| `CLASS_RAW_FILE` | `data/class.json` | 教务导出的原始数据，只在生成索引时用 |
| `CLASS_INDEX_YEARS` | `2022-2026` | 保留的年级范围，也可以写 `22-26`，只在生成索引时用 |
| `CLASS_INDEX_SQLITE_FILE` | `data/class-index.sqlite` | 同时生成的 SQLite 文件，写 `-` 跳过，只在生成索引时用 |

```bash
pnpm class:index
```

生成新索引后要重启机器人。

## 数据库

默认用 SQLite，不需要任何配置，数据在 `data/qq-group-ops.db`。

| 变量 | 默认 | 说明 |
|---|---|---|
| `SQLITE_PATH` | `data/qq-group-ops.db` | SQLite 文件路径 |
| `DATABASE_URL` | 空 | 设置后优先于 `SQLITE_PATH`，取值见下 |

| `DATABASE_URL` | 含义 |
|---|---|
| 留空 | 用 `SQLITE_PATH` |
| `postgres://用户:密码@主机:5432/库名` | PostgreSQL |
| `sqlite:./data/qq-group-ops.db` | 指定 SQLite 文件 |
| `memory` 或 `sqlite::memory:` | 只放在内存，重启就没了，仅供调试 |

本地试 PostgreSQL 可以先跑 `pnpm db:up`，用 Docker 启动一个数据库。

| | SQLite（默认） | PostgreSQL（可选） |
|---|---|---|
| 部署 | 单文件，不需要别的服务 | 需要数据库服务 |
| 适合 | 单群或中小规模 | 数据量大，或已有 PostgreSQL 运维条件 |
| 备份 | 机器人每天自动备份 | 用 `pg_dump`，见[备份与恢复](./OPERATIONS.md#备份与恢复postgresql) |

- 两种数据库都**只能跑一个机器人进程**，因为状态缓存在内存里。
- 换数据库不会搬走旧数据。
- 启动时自动建表和升级表结构，不用手工改。

### 数据写入

- 读取走内存；修改同时写内存和排队写数据库，在**回复用户前**和**退出前**写完。
- 某一次写入失败只记日志，不影响后面的写入。失败条数在 `/status proc` 里看。
- 审计和入群申请在启动时全部载入内存，数量由热改项 `auditLogRetentionDays` 控制。

### 数据表

| 表 | 内容 |
|---|---|
| `identity_bindings` | 官方 ID 与 QQ号、群号的对应关系 |
| `short_codes` | 短码与官方 ID 的对应关系 |
| `permission_grants` | 角色授权 |
| `user_profiles`、`user_public_profiles` | 个人资料；QQ 昵称与头像地址 |
| `class_aliases` | 班级、学院、专业别名 |
| `group_configs`、`group_keywords`、`group_settings` | 群规则和全局规则；`group_settings` 还存定时发言任务和通知门槛 |
| `rule_changes` | 规则改动记录 |
| `group_message_modes` | 各群的全量消息模式 |
| `join_requests`、`join_lists` | 入群申请；入群名单 |
| `group_member_changes` | 成员进群、离群记录 |
| `punishment_records`、`appeal_records` | 处罚记录、申诉 |
| `blacklist_entries` | 本群和全局黑名单 |
| `audit_records` | 审计记录 |
| `activities`、`activity_details`、`activity_settings`、`activity_groups` | 活动、短码与限制、扩展设置、发布群 |
| `activity_registrations`、`activity_waitlist`、`activity_answers` | 报名、候补、附加问题的答案 |
| `activity_notifications`、`activity_subscriptions` | 活动通知去重与每日计数；旧版活动订阅 |
| `polls`、`poll_votes` | 群投票、选票 |
| `collect_forms`、`collect_form_submissions` | 信息收集表、填写内容 |
| `feedback_tickets` | 举报和意见 |
| `private_faqs` | 私信常见问答 |
| `notification_subscriptions`、`notification_deliveries` | 通知订阅、投递记录 |
| `menu_deliveries` | 首次私信菜单的发送记录 |
| `platform_settings` | 改过的热改项 |
| `admin_api_tokens` | 后台一次性登录令牌，只存哈希 |

每类数据保留多久、匿名化时怎么处理，见[数据合规建议](./DATA-COMPLIANCE.md)。

### 群规则怎么存

- 关键词、警告文案、几个开关和禁言时长存在 `group_configs` 和 `group_keywords`，其余字段存在 `group_settings`。
- 全局规则存在同样的表里，`group_id` 写成 `__default__`，**只存设置过的字段**（ADR-0072）。
- 每个字段按「本群、全局、内置默认」的顺序取值。恢复继承就是删掉这个字段的单独设置。
- 时段规则存在字段 `schedules`，只在判断时临时换掉生效值。全局时段不影响本群单独设置过的字段。

## 日志与时区

| 变量 | 默认 | 说明 |
|---|---|---|
| `LOG_LEVEL` | `info` | `debug`、`info`、`warn`、`error`；`pnpm dev` 默认 `debug` |
| `LOG_FILE` | `logs/qq-group-ops.log` | 日志文件，每行一个 JSON；留空就不写文件 |
| `LOG_CONSOLE` | `true` | 是否输出到控制台 |
| `LOG_COLOR` | `auto` | `auto` 按终端判断，`always` 总是彩色，`never` 不用彩色；`auto` 遵守 `NO_COLOR` 和 `FORCE_COLOR` |
| `TZ` | `Asia/Shanghai` | 日志和卡片显示时间用的时区，数据库里统一存 UTC |

## 系统配置（热改项，`/config`）

默认值写在代码里，改过的值存在数据库。改法有两种，都**立即生效**：

```text
/config                    # 私信机器人，看每一项的当前值和来源
/config set <项> <值>       # 改一项，值不合法会被拒绝
/config clear <项>          # 恢复默认
```

或者在后台「配置」页修改。两种方式都只有全局超管能用，每次改动都写审计。

### 数据保留

| 项 | 默认 | 说明 |
|---|---|---|
| `rawMessageRetentionDays` | `0` | 触发处罚的消息原文保留几天，`0` 不保存，`-1` 一直保留。单个群可以用 `/rules set rawMessageRetentionDays` 另设 |
| `auditLogRetentionDays` | `180` | 审计、处罚、已处理的入群申请等记录保留几天，`-1` 或 `0` 一直保留 |
| `joinRequestTtlDays` | `7` | 入群申请几天没处理就标成过期，`0` 不过期 |
| `dbBackupIntervalHours` | `24` | 每隔几小时备份一次 SQLite，最大 720，`0` 关闭。PostgreSQL 不备份 |
| `dbBackupKeep` | `7` | 保留最近几份备份，1–365 |

机器人启动时和之后每 24 小时清理一次过期数据。待审批的申请不会被清理，只会标成过期。
消息原文到期后只清原文，处罚记录按 `auditLogRetentionDays` 保留。

### 消息与通知

| 项 | 默认 | 说明 |
|---|---|---|
| `menuFirstPush` | `persistent` | 首次私信发常用菜单时，`persistent` 每人只发一次，`memory` 每次重启后重新计；`pnpm dev` 第一次启动时用 `memory` |
| `newcomerGuideEnabled` | 关 | 有人加机器人好友、把机器人拉进群时，私信对方接下来怎么用（ADR-0110） |
| `digestHour` | `9` | 每日、每周小结几点发，0–23 |
| `activityNotifyDailyLimit` | `3` | 活动通知每人每天最多几条，`0` 不限 |
| `activityNotifyRatePerSecond` | `5` | 活动通知每秒最多发几条，1–100，超出的排队等待 |
| `appealHoldMinutes` | `15` | 一位审核员几分钟没处理申诉，就转给下一位，1–10080 |
| `scheduledAnnounceEnabled` | 关 | 定时发言总开关 |
| `scheduledAnnounceHourlyLimit` | `6` | 定时发言每个群每小时最多几条，`0` 不限 |
| `mentionEveryoneEnabled` | 关 | 活动和定时发言能不能 @全体成员。先用 `/testat all` 试通再打开；打开后每个活动、每条任务还要单独设置 |

QQ 对机器人主动发的消息有限额，活动通知的两项限制是为了不把额度用完。调大之前先了解[官方的频率规定](https://bot.q.qq.com/wiki/develop/api-v2/)。

### 周期与自动更新

| 项 | 默认 | 说明 |
|---|---|---|
| `scanIntervalMs` | `60000` | 周期任务多久检查一次，单位毫秒。`0` **关闭所有周期任务**，包括清理、提醒和自动更新 |
| `joinSyncIntervalMs` | `600000` | 多久和 QQ 核对一次入群申请，单位毫秒。`0` 只在发 `/sync` 时核对 |
| `deployCheckIntervalMs` | `60000` | 多久检查一次有没有新版本，单位毫秒，1000–3600000 |
| `deployRestartDelayMinutes` | `10` | 发现新版本后等几分钟再替换并重启。`0` 提醒之后马上更新 |
| `autoRestartOnDeploy` | 开 | 到点后是否自动更新。关掉后仍会提醒，要点「立即应用」才更新 |
| `pullReleases` | 关 | 自己从 GitHub Release 下载新版本，不靠 SSH 上传，见[让机器人自己下载](./CD.md#让机器人自己下载) |

自动更新的流程见[自动发布](./CD.md#3-部署包里有什么怎么生效)。

### 管理后台

| 项 | 默认 | 说明 |
|---|---|---|
| `adminApiGroupLogin` | 开 | 本群超管、群管理员、审核员能不能登录后台。关掉后已登录的人立即失效 |
| `adminApiSessionTtlMinutes` | `720` | 多少分钟没操作就要重新登录 |
| `adminApiTokenTtlMinutes` | `10` | 登录链接多少分钟内有效 |
| `adminApiRateLimitPerMinute` | `60` | 每个登录每分钟最多请求几次，`0` 不限 |

### 显示

| 项 | 默认 | 说明 |
|---|---|---|
| `displayTimezone` | `Asia/Shanghai` | 卡片显示时间用的时区。默认值取自 `.env` 的 `TZ`，恢复默认时也回到那里 |
| `activityStatsFontUrl` | Noto Sans SC 官方地址 | 活动统计图片的中文字体，系统里没有中文字体时才下载；留空只用系统字体。改成别的地址后只从那里下载，不看 `downloadMirror` |
| `downloadMirror` | `auto` | 从 GitHub 下载字体和新版本时走哪条线路。`auto` 先测速，挑最快的；`direct` 直连；也可以选一个镜像，只用它，连不上就报错 |

### 来源与限制

- 「来源」有三种：**内置默认**、**`.env` 默认**（只有 `displayTimezone`）、**已覆盖**。
- 数据库里的值读不出来时，用内置默认值启动，并在 `/config` 里标出来。
- 密钥、端口、数据库、日志、路径这些核心项只能改 `.env` 并重启，`/config` 和后台都改不了。

## 管理后台与管理 API

默认关闭。打开后，机器人进程会多监听一个本机端口，和 Webhook 端口分开。
这些都是核心项，只能写在 `.env`。怎么打开、怎么配反向代理见[管理后台](./OPERATIONS.md#管理后台)，接口见[管理 API](./ADMIN-API.md)。

| 变量 | 默认 | 说明 |
|---|---|---|
| `ADMIN_API_ENABLED` | `false` | 设为 `true` 才启动 |
| `ADMIN_API_HOST` | `127.0.0.1` | 监听地址，只给本机的反向代理访问 |
| `ADMIN_API_PORT` | `8787` | 监听端口 |
| `ADMIN_API_SESSION_SECRET` | 无 | 打开时**必填**，至少 32 个字符，用来签名登录状态。换掉它，所有人都要重新登录 |
| `ADMIN_API_COOKIE_SECURE` | `false` | 用 HTTPS 访问时设为 `true` |
| `ADMIN_API_PUBLIC_BASE_URL` | 空 | 浏览器访问后台的地址，用来生成登录链接；留空时要手工粘贴令牌 |
| `ADMIN_API_ALLOWED_OPENIDS` | 空 | 只允许这些官方 ID 拿登录链接，逗号分隔；留空表示审核员及以上都可以 |
| `ADMIN_API_TOKENS` | 空 | 给脚本用的长期令牌，写法见[机器令牌](./ADMIN-API.md#机器令牌e1-e) |
| `ADMIN_API_WEB_DIR` | `web/dist` | 后台网页的文件目录，由机器人直接提供；想用 nginx 提供就设成空值 |

生成会话密钥：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## 安全提醒

- 不要提交 `.env`，不要把 Client Secret、令牌和数据库密码发到 Issue 或日志里。
- 生产环境建议用 Docker secrets 或部署平台的密钥管理。
- 热改项里没有任何凭据。能改配置不等于能看到密钥，接口和页面只显示密钥有没有配置。
