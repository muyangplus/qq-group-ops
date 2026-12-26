# 管理 API

管理后台与外部脚本使用的 HTTP 接口：怎么认证、谁能调用、有哪些端点。
部署、反向代理与排障见 [OPERATIONS.md](./OPERATIONS.md) 的「管理后台」，每个页面能做什么见 [ADMIN-BACKEND.md](./ADMIN-BACKEND.md)。

标题里的 `E1-d`、`E1-g` 等编号来自最初的任务拆分，代码注释仍在引用，所以保留。

## 目录

- [1. 认证](#1-认证)
- [2. 运行形态](#2-运行形态)
- [3. 权限](#3-权限)
- [4. 通用约定](#4-通用约定)
- [5. 端点](#5-端点)
- [6. 网页前端（E2）](#6-网页前端e2)
- [7. 明确不做](#7-明确不做)

## 1. 认证

### 网页登录（E1-a、E1-b）

登录用「机器人私信一次性令牌 + 会话 cookie」，没有账号密码：

```text
① 审核员及以上私信机器人 /admin login
② 机器人签发一次性令牌，私信给出链接和可粘贴的令牌
③ 浏览器打开 <ADMIN_API_PUBLIC_BASE_URL>/login?token=…（链接点不动就手工粘贴令牌）
④ POST /auth/token 兑换，令牌立即作废，种下会话 cookie
```

- 令牌是随机串，只能用一次，默认 10 分钟过期。数据库的 `admin_api_tokens` 表只存 `sha256`，拿到库也得不到可用令牌。
- 全局超管，以及至少在一个群里是审核员、群管理员或本群超管的人，可以签发和登录（ADR-0093）。热改项 `adminApiGroupLogin` 关掉后只剩全局超管；`ADMIN_API_ALLOWED_OPENIDS` 可再收窄能签发的人。
- 权限每次请求现查。登录后被撤销权限、权限到期，或上面的开关被关掉，下一次请求就返回 401 `access_revoked`，会话作废。
- 会话是签名 cookie（`HttpOnly`、`SameSite=Strict`，配了 TLS 再加 `Secure`），默认 12 小时滑动过期。会话记录只在内存里，机器人重启后要重新登录。
- 机器人不可用时，在服务器上执行 `pnpm admin:token --user=<openid|#短码> [--ttl=10]` 直接签发。

两轴权限画像由 `GET /auth/me` 返回：平台权限（240）和各群权限（120 / 130 / 140）。前端据此显示或隐藏入口。

### 机器令牌（E1-e）

脚本调用用 `ADMIN_API_TOKENS` 配置的长期令牌，请求头是 `Authorization: Bearer <令牌>`：

```text
token:scope1|scope2[@到期 ISO 时间]      多个令牌用 , 分隔
```

- `*` 表示全部，`read` / `write` 表示全部读 / 写，也可以按域写成 `read:<域>` / `write:<域>`。
- 机器令牌不看人的权限，**能做什么只由 scope 决定**，请按最小需要配置。
- 没有登记域的端点要求粗粒度的 `read` / `write`，只有细粒度 scope 的令牌会被拒绝。
- 令牌太短、scope 写错或缺失时启动失败，不会带着半套凭据运行。
- 审计里的操作人记为 `machine:<前 8 位>`，完整令牌不进日志和审计。
- 不需要 `X-Admin-Request` 头。

| 域 | 读 | 写 | 覆盖内容 |
|---|---|---|---|
| `join` | ✅ | ✅ | 待审批、审批、同步官方队列 |
| `audit` | ✅ | | 审计列表与导出 |
| `punish` | ✅ | ✅ | 处罚记录与处置 |
| `blacklist` | ✅ | ✅ | 黑名单 |
| `appeal` | ✅ | ✅ | 申诉队列与复核 |
| `rule` | ✅ | ✅ | 群规则、关键词、恢复继承 |
| `notify` | ✅ | ✅ | 话题门槛、测试推送、订阅与投递记录 |
| `activity` | ✅ | ✅ | 活动与名单导出 |
| `announce` | ✅ | ✅ | 定时发言 |
| `alias` | ✅ | ✅ | 别名表 |
| `form` | ✅ | ✅ | 收集表、填写内容与导出 |
| `feedback` | ✅ | ✅ | 举报和意见、处理与开关 |
| `private` | ✅ | ✅ | 私信常见问答、私信菜单 |
| `settings` | ✅ | ✅ | 热改配置 |
| `reports` | ✅ | | 报表与导出 |
| `status` | ✅ | ✅ | 状态、周期任务、健康、模块重试 |
| `perm` | ✅ | ✅ | 权限授予与撤销 |
| `identity` | ✅ | | 身份映射 |
| `token` | ✅ | ✅ | 登录令牌查看与作废 |
| `deploy` | | ✅ | 部署回滚 |

登记表在 `src/adminApi/scopes.ts`，新增端点时要同步登记。

### 为什么这样选

比较过账号密码和「不登录、只靠网络隔离」：前者要在服务器上多存一类凭据，后者没有身份，做不了最小权限和审计。
一次性令牌自带 openid，正好就是机器人的用户 ID，可以直接复用现有权限；撤销某人的全局超管后，他也就不能再签发。

## 2. 运行形态

| 入口 | 进程 | 读 | 写 | 用途 |
|---|---|---|---|---|
| `ADMIN_API_ENABLED=true` | 机器人进程内的第二个监听口，默认 `127.0.0.1:8787` | ✅ | ✅ | 正常使用 |
| `pnpm admin:api` | 独立进程，默认同一地址 | 部分 | ❌ 503 | 不方便重启机器人时的只读巡检 |

- **同进程、独立监听口**（E1-d）：后台与机器人共用一份内存状态，改规则立即生效，不会出现两份缓存互相覆盖。监听口与 Webhook 端口分开，所以 Webhook 对外时后台仍可只留在本机。
- 两个入口不能共用端口。巡检先占了端口时，机器人照常运行，只是没有写端点；要同时用就给巡检换一个 `ADMIN_API_PORT`。
- `DATABASE_URL=memory` 时没有令牌表，监听口不会启动。
- 端口被占用只记错误，不影响机器人收消息。
- `/restart` 或自动部署期间后台会断开几秒，之后要重新登录。

## 3. 权限

### 逐端点门槛（E1-g）

`240` 是全局超管，`140` 是本群超管，`130` 是群管理员，`120` 是审核员，后三种只对被授权的群有效。目前没有要求 140 的端点。权限不足返回 403 并写一条 `admin_api:denied` 审计。
新增端点时，`test/adminApiGroupAdminScope.test.ts` 要补一条「拿别的群去碰」的用例，否则测试不通过。

| 端点 | 门槛 |
|---|---|
| `GET /api/status`、`/api/tasks`、`/api/health`、`/api/settings`、`/api/tokens`、`/api/identities`、`/api/permissions`、`/api/aliases`、`/api/private/faqs`、`/api/private/menu` | 240 |
| `GET /api/notify/topics`、`/api/notify/subscriptions`、`/api/rules/overrides` | 240 |
| `GET /api/rules?group=`、`POST /api/rules/try` | 本群 120；全局规则（`__default__`）240 |
| `GET /api/rules/history?group=` | 本群 130；全局规则 240 |
| `GET /api/join/list?group=`、`PUT /api/join/list`、`PUT /api/join/list/expiry`、`DELETE /api/join/list?group=` | 本群 130 |
| `GET /api/pending`、`/api/activities` | 按本群 120 裁剪，看不到的群不返回，不报错 |
| `GET /api/people`、`/api/people/:userId` | 登录即可，只含自己本群 120 的群里的记录；全局黑名单和平台级审计只有 240 能看。机器令牌要 `read` |
| `GET /api/audit`、`/api/punishments`、`/api/appeals`、`/api/notify/deliveries` | 240 可看全部；其余必须带 `?group=` 且本群 120 |
| `GET /api/blacklist?group=` | 本群部分 120；全局部分只有 240 能看，否则 `globalVisible: false` |
| `GET /api/reports` | 240 可看全部；其余必须带 `?group=` 且本群 130 |
| `GET /api/audit/export.csv`、`/api/reports/export.csv` | 本群 130（脱敏）；`full=1` 或不带 `group` 要 240 |
| `GET /api/activities/:code/export.csv` | 本群 130，`full=1` 也是 130 |
| `GET /api/activities/fields` | 登录即可 |
| `GET /api/scheduled-announcements?group=` | 必须带 `group`，本群 130 |
| `GET /api/forms`、`/api/forms/:code`、`/api/forms/:code/export.csv` | 本群 130，`full=1` 也是 130 |
| `GET /api/feedback` | 240 可看全部；其余必须带 `?group=` 且本群 120。提交人只有 130 能看到，针对自己的举报不返回 |
| `POST /api/join/sync` | 本群 120 |
| `POST /api/pending/:requestId/approve`、`/reject` | 本群 130 |
| `POST /api/punishments/:code/:action`、`POST /api/appeals/:code/:decision` | 本群 120；拉黑带 `scope=global` 时 240 |
| `POST /api/blacklist`、`DELETE /api/blacklist/:userId` | 本群 120；`scope=global` 时 240 |
| `PUT /api/rules`、`POST /api/rules/keywords`、`/reset-fields`、`/reset`、`/revert` | 本群 130；`group=__default__` 时 240 |
| 活动的写端点 | 活动所属群 130 |
| 定时发言的写端点 | 任务所属群 130（不接受客户端另传 `group`） |
| 收集表的写端点 | 表所属群 130 |
| `POST /api/feedback/:code/done`、`/dismiss` | 本群 120 |
| `PUT /api/feedback/box` | 本群 130 |
| `POST /api/notify/test` | 登录即可，只发给自己 |
| `PUT /api/notify/levels`、`POST /api/notify/levels/reset` | 240 |
| 别名、配置、权限、令牌、模块重试、部署回滚的写端点 | 240 |

## 4. 通用约定

- **写操作必须带** `X-Admin-Request: 1`（机器令牌除外），用来防跨站请求。没有开启 CORS，网页与接口要同源部署。
- **限流**：兑换令牌按 IP 每分钟 10 次；每个会话默认每分钟 60 次，可用热改项 `adminApiRateLimitPerMinute` 调整。
- **`group` 参数**是内部群 ID（`/auth/me` 的 `groups[].groupId`），不接受群短码。
- **展示信息**：人和群都附带 `AdminApiEntityRef`（`label`、`externalId`、`shortCode`、`officialId`）。`label` 按「绑定号 → 短码 → 截断 ID」取值；读接口只查已有短码，不会新建。人还可能带 `nickname`（QQ 昵称）和 `avatarUrl`（头像地址，由浏览器直接加载），来源与缺失情况见 ADR-0080。
- **审计**：每个写操作记一条 `admin_api:*`，存在 `audit_records` 表。定时发言例外，由领域服务统一记 `announce_*`，与指令共用同一条。
- **CSV** 带 UTF-8 BOM，导出动作会写审计。
- **消息原文**：只有处罚记录会带触发原文，而且要开启 `rawMessageRetentionDays` 才有；其它接口不返回聊天内容。

错误响应的形状是 `{ error, message }`，`message` 是可以直接给人看的中文：

| 状态码 | 含义 |
|---|---|
| 400 | 参数或取值不合法，没有任何改动 |
| 401 | 没有登录、会话过期，或权限已被撤销（`access_revoked`） |
| 403 | 权限或 scope 不够 |
| 404 | 对象不存在 |
| 409 | 和现在的状态冲突：已经被别人处理、正在处理，或菜单在别处改过 |
| 424 | QQ 没有接受操作或没有回应，原因在 `message` 里 |
| 429 | 触发限流 |
| 503 | 当前进程没有这项能力（多见于只读巡检） |

## 5. 端点

### 登录与公开端点

| 端点 | 说明 |
|---|---|
| `GET /healthz` | 不需要登录。返回版本、运行时长、构建指纹、已应用版本和可回滚版本；读不到时写 `unknown` / `unavailable` |
| `POST /auth/token { token }` | 兑换一次性令牌；没有任何群的权限时返回 403 `no_access` |
| `POST /auth/logout` | 退出 |
| `GET /auth/me` | 当前账号、到期时间、权限画像 |

### 入群审批（E1-c、E1-d）

| 端点 | 说明 |
|---|---|
| `GET /api/pending` | 待审批列表，可按群过滤、分页；填过资料的申请人附 `profile`（学号打码）；离开过本群的附 `left { at, byBot }`，`byBot` 为 `false` 表示 QQ 没说明原因；本群有名单时附 `listCheck { outcome, sameName }` |
| `POST /api/pending/:requestId/approve` | 通过。`:requestId` 可以是完整申请 ID 或 `#短码` |
| `POST /api/pending/:requestId/reject { reason }` | 拒绝，`reason` 可留空 |
| `POST /api/join/sync { group }` | 拉取官方申请队列，可重复执行 |
| `GET /api/join/list?group=` | 本群名单的总人数、各班人数、导入的人和删除时间；没有返回姓名的接口 |
| `PUT /api/join/list { group, entries, keepDays }` | 整份替换名单。`entries` 是 `{ name, className? }` 数组，最多 5000 人；`keepDays` 为 1–180 |
| `PUT /api/join/list/expiry { group, keepDays }` | 改删除时间，从现在算起 |
| `DELETE /api/join/list?group=` | 立即删除名单 |

两个人同时处理同一条申请时，只有先到的生效，后到的收到 409。
QQ 没接受操作（没权限、频率限制）或没等到回应时返回 424，`message` 写明原因，申请仍在待审批里。
批量审批没有单独的接口：页面逐条调上面两个端点，碰到会话限流（429 `rate_limited`）就等一会儿再继续。

### 审计（E1-i、E1-q）

| 端点 | 说明 |
|---|---|
| `GET /api/audit` | 筛选：`group`、`actor`、`target`、`action`、`status`、`from`、`to`，可叠加；返回 `total` |
| `GET /api/audit/export.csv` | 第 39 条。导出原始审计行，只支持 `group` 和 `full`，**不跟随列表的其它筛选** |

`actor` 和 `target` 可以写 openid、QQ号、`#短码` 或展示名。`from` / `to` 收 `YYYY-MM-DD`（本地日，`to` 含当天）或 ISO 时间，格式不对返回 400。
默认导出会脱敏，`full=1` 导出完整 ID。

### 处罚、黑名单、申诉（E1-i、E1-j）

| 端点 | 说明 |
|---|---|
| `GET /api/punishments` | 处罚记录，可按 `group`、`status`（`active` / `released`）过滤 |
| `POST /api/punishments/:code/release` | 解除，可带 `note` |
| `POST /api/punishments/:code/mute` | 改禁言时长，`seconds` 为 0 表示解除禁言 |
| `POST /api/punishments/:code/kick` | 移出群 |
| `POST /api/punishments/:code/blacklist` | 拉黑，可带 `scope`、`reason`、`days` |
| `GET /api/blacklist` | 本群一组、全局一组；会到期的条目带 `expiresAt` |
| `POST /api/blacklist { scope, group?, userId, reason?, days? }` | 加入黑名单，默认同时移出群。`userId` 可以写 QQ号、`#短码` 或官方 ID；`days` 是 1–3650 的整数，不带就是永久 |
| `DELETE /api/blacklist/:userId?scope=&group=` | 移除 |
| `GET /api/appeals` | 申诉队列，附剩余时限和当时的处罚（`punishment`：动作、原因、原文、状态；记录已清理时没有） |
| `POST /api/appeals/:code/accept` | 通过申诉，同时解除对应处罚；撤回消息和移出群不可逆 |
| `POST /api/appeals/:code/reject` | 驳回，可带 `note` |

处置一条处罚会连带把它的待处理申诉判为通过，响应里的 `acceptedAppeals` 是条数。申诉处理结果会私信申诉人；处罚没能解除时返回 409，申诉保持待处理。

### 查人

| 端点 | 说明 |
|---|---|
| `GET /api/people?q=` | 按 QQ号、昵称（可以只写一部分）、`#短码` 或 openid 找人，最多 20 个，附各类记录的条数 |
| `GET /api/people/:userId` | 这个人的待审批申请、处罚、申诉、黑名单，以及最近 20 条相关审计（总数 `auditTotal`） |

只从看得到的群里找：别的群有没有这个人不会透露，看不到任何记录时返回 404。只读巡检进程没有这两个端点，返回 503。

### 群规则（E1-d、E1-j、E1-s）

| 端点 | 说明 |
|---|---|
| `GET /api/rules?group=` | 覆盖字段与合并后的生效值；正在某个时段里时带 `activeSchedule` |
| `PUT /api/rules { group, field, value }` | 改一项 |
| `PUT /api/rules { group, updates: [{ field, value }] }` | 一次改多项，最多 20 项；任何一项不合法则全部不保存 |
| `POST /api/rules/keywords { group, action, words }` | 批量增删关键词；已存在或不存在的词进 `skipped`，不影响其它词 |
| `POST /api/rules/reset-fields { group, fields }` | 指定字段恢复继承 |
| `POST /api/rules/reset { group }` | 整群恢复继承，包括关键词 |
| `GET /api/rules/history?group=` | 改动记录，从新到旧，最多 100 条；`revert` 写明现在改回去会改哪些、哪些后来又改过不会动 |
| `POST /api/rules/revert { group, changeId }` | 改回一次改动；没有可改回的项时 400 |
| `POST /api/rules/try { group, kind, text, day?, time?, newcomer?, offenses? }` | 试一试，`kind` 是 `message` 或 `join`；`day`（0 = 周日）和 `time`（`23:00`）一起给。只判断不处理，不保存输入 |
| `GET /api/rules/overrides` | 哪些群单独改过哪些字段 |

`group=__default__` 表示全局规则。时段规则是字段 `schedules`，值是 JSON：`[{ start, end, days, set: { 字段: 值 } }]`，`days` 为空表示每天。字段名和取值写法与 `/rules set` 相同，回执的 `changes` 给出改动前后的生效值。

### 别名

`GET /api/aliases`、`PUT /api/aliases { alias, target }`、`DELETE /api/aliases/:alias`：班级 / 学院 / 专业别名，类型按班级库自动判断；没有加载班级库时返回 400。

### 私信问答

`GET /api/private/faqs`、`POST /api/private/faqs { question, answer, keywords?, enabled? }`、`PUT /api/private/faqs/:id`（只传要改的字段）、`DELETE /api/private/faqs/:id`，都要 240。写操作返回整份新列表。

### 私信菜单

都要 240，都会实时访问 QQ；QQ 不接受时回 424，`message` 写原因。

- `GET /api/private/menu` → `{ state, current, ours, restores }`。`state`：`off` 没有菜单、`on` 已启用、`outdated` 启用的是更新前的、`other` 是别处配的。`current` 是 QQ 上现在的菜单，`ours` 是启用后的，`restores` 表示停用时会恢复启用前那份。
- `POST /api/private/menu/enable { replace? }`：启用或更新。`state` 是 `other` 时要 `replace: true`，否则 409。
- `POST /api/private/menu/disable`：停用。菜单在别处改过时回 409，不动它。

### 活动（E1-d、E1-k）

| 端点 | 说明 |
|---|---|
| `GET /api/activities` | 列表，附报名和候补人数、发布群、截止时间 |
| `GET /api/activities/fields` | 可改字段的清单与填写提示 |
| `POST /api/activities { group, title }` | 新建草稿并绑定所属群，不会发消息 |
| `PUT /api/activities/:code { field, value }` | 改一个字段，写法与 `/activity set` 相同，`clear` 表示清空 |
| `POST /api/activities/:code/copy { title? }` | 复制成新草稿，不带报名和时间；`title` 不传就沿用 |
| `POST /api/activities/:code/share` | 向 QQ 要一条分享链接，返回 `{ code, title, status, url }`；QQ 没给时回 424 |
| `POST /api/activities/:code/open { sendCards? }` | 开放报名。`sendCards: true` 时往所有发布群发活动卡片、私信订阅者，活动设了 `mentionAll` 时再 @全体，结果在 `delivery: { sent, failed }` 和 `message`；不传或 `false` 只改状态 |
| `POST /api/activities/:code/close` | 结束报名 |
| `POST /api/activities/:code/cancel { notify? }` | 取消活动。`notify: true` 时私信已报名和候补的人，私信在后台发，不等发完就返回；不传或 `false` 只改状态 |
| `POST /api/activities/:code/groups { group }` | 添加发布群，重复添加不报错 |
| `DELETE /api/activities/:code/groups/:group` | 移除发布群；移除最后一个会回到所属群 |
| `GET /api/activities/:code/export.csv` | 名单，默认清空学号、班级、学院和附加问题的答案；`full=1` 才带 |

名额调小到满员时会广播「活动已满」，改动部分字段会私信已报名的人，与指令一致。

### 定时发言（E1-t）

| 端点 | 说明 |
|---|---|
| `GET /api/scheduled-announcements?group=` | 列表，附后五次执行时间、总开关状态和每小时上限 |
| `POST /api/scheduled-announcements` | 新建，字段为 `group`、`cron`、`text`，可选 `mode`、`title`、`quote`、`buttons`、`reference`、`mentionAll`；默认停用 |
| `PUT /api/scheduled-announcements/:id` | 只传要改的字段，`enabled` 控制启停 |
| `POST /api/scheduled-announcements/:id/image { data }` | 加图片或换一张，`data` 是 base64；只收 png / jpg，最大 5 MB |
| `GET /api/scheduled-announcements/:id/image` | 原图，供页面预览 |
| `DELETE /api/scheduled-announcements/:id/image` | 去掉图片 |
| `DELETE /api/scheduled-announcements/:id` | 删除，图片一起删 |
| `POST /api/scheduled-announcements/:id/send` | 立即发一条。**群里真的会收到**，也计入每小时上限 |

### 收集表

| 端点 | 说明 |
|---|---|
| `GET /api/forms?group=` | 列表，带已收份数 |
| `GET /api/forms/:code` | 一张表和收到的全部内容 |
| `POST /api/forms` | 新建，不会自动发群 |
| `PUT /api/forms/:code` | 改标题、说明、题目、截止时间 |
| `POST /api/forms/:code/send` | 把填写入口发到群里。**群里真的会收到** |
| `POST /api/forms/:code/close` | 停止收集 |
| `DELETE /api/forms/:code` | 删除，填写内容一起删，不能恢复 |
| `GET /api/forms/:code/export.csv` | 默认不带填写人，填空题只写「已填」；`full=1` 导出完整内容 |

### 举报和意见

| 端点 | 说明 |
|---|---|
| `GET /api/feedback?group=&status=` | 列表，附这个群是否打开 |
| `POST /api/feedback/:code/done`、`/dismiss` | 标成已处理或不处理，并私信告诉提交人处理完了。不处罚任何人 |
| `PUT /api/feedback/box` | 打开或关闭某个群的举报和意见箱 |

### 通知（E1-i、E1-j、E1-p）

| 端点 | 说明 |
|---|---|
| `GET /api/notify/topics` | 话题、当前门槛、订阅人数 |
| `PUT /api/notify/levels { topic, level }` | 改门槛，所有群共用。`-1` 不限，`110`–`140` 按群内权限，`210`–`240` 按平台权限 |
| `POST /api/notify/levels/reset` | 恢复默认门槛 |
| `POST /api/notify/test { group? }` | 给自己发一张测试卡 |
| `GET /api/notify/subscriptions` | 谁订了什么、现在够不够门槛；可按 `topic`、`group`、`user`、`ineligible=1` 筛选 |
| `GET /api/notify/deliveries` | 投递记录与失败原因，附按状态汇总 |

订阅是个人选择，接口不提供替别人订阅或退订。

### 报表（E1-l）

`GET /api/reports?group=&days=` 返回群活跃、审核量、活动报名、通知投递、成员进出五块统计；`days` 为 1–90，默认 7，按本地日分组。
`GET /api/reports/export.csv` 导出同一份数据。
「群活跃」统计的是审批、处罚、报名、投递这类管理事件，**不是发言量**（见 ADR-0059）。
成员进出是 `joined`、`left`（含机器人移出的）和 `totals.removed`（只算机器人移出的），不计入「群活跃」（见 ADR-0088）。
`handlers.people` 是每个审核员处理了多少申请、申诉、处罚，以及申请和申诉的平均用时（秒，没处理过时缺省）；`handlers.robot` 是机器人按规则和黑名单自动处理的申请数。口径见 ADR-0104。

### 权限与身份（E1-m、E1-n）

| 端点 | 说明 |
|---|---|
| `GET /api/permissions?group=` | 全局超管与选定群的三种角色；会到期的成员带 `expiresAt` |
| `POST /api/permissions { action, role, group?, userId, days? }` | `action` 为 `grant` / `revoke`；`role` 为 `super` / `group_super` / `group_admin` / `moderator`。`days` 是 1–3650 的整数，不带就是永久；`super` 不能带 |
| `GET /api/identities` | QQ号、群号与官方 ID 的对应关系，只读 |

不能撤销自己的全局超管，也不能撤掉最后一个。撤销本来就没有的授权时返回 `changed: false`。

### 状态与运维（E1-c、E1-i、E1-o、E1-u）

| 端点 | 说明 |
|---|---|
| `GET /api/status` | 版本、数据库、运行时长、会话数 |
| `GET /api/tasks` | 周期任务的节拍与上次、下次执行时间，以及等待生效的新版本 |
| `GET /api/health` | 进程、写队列、数据库、模块健康、重启与回滚现场、部署版本 |
| `POST /api/health/modules/:key/retry` | 重新加载一个降级模块，不重启进程。仍然失败时也是 200，看 `ok` 与 `message` |
| `POST /api/deploy/rollback` | 重新应用上一个部署包。没有可回滚的版本时也是 200，看 `result.ok` 与 `result.message` |

### 登录令牌（E1-r）

`GET /api/tokens` 按人汇总还没使用的登录链接，并列出机器令牌的数量和 scope（不返回令牌内容）。
`POST /api/tokens/revoke { user }` 作废某人全部未使用的链接。它**不会让已登录的人下线**；要立刻全部下线，请重启机器人。

### 配置（E2-f）

| 端点 | 说明 |
|---|---|
| `GET /api/settings` | 热改项的当前值与来源，以及 `.env` 核心项；密钥类只返回是否已配置。只能从几个值里选的项带 `choices` |
| `PUT /api/settings { key, value }` | 改一项，与 `/config set` 同一套校验，立即生效 |
| `DELETE /api/settings/:key` | 恢复默认值 |

## 6. 网页前端（E2）

`web/` 是独立的 Vite + Vue 3 项目，开发命令见 [DEVELOPMENT.md](./DEVELOPMENT.md)。

- **登录状态**：没有会话时跳到登录页并记住原地址；任何接口返回 401 都会回到登录页，并说明是会话过期。
- **权限呈现**（E2-d）：按 `/auth/me` 隐藏或禁用入口，这只是体验，真正的限制在服务端。
- **展示口径**（E2-f）：列表里显示绑定号或短码，完整官方 ID 只放在「详情」里，`test/webScaffold.test.ts` 会检查。
- **交付**（E2-e）：`web/dist` 随部署包一起发布，默认由管理 API 托管（`ADMIN_API_WEB_DIR`），反向代理把整个域名转到 `8787` 即可；也可以改用 nginx 托管静态文件。两种写法见 [OPERATIONS.md](./OPERATIONS.md)。

## 7. 明确不做

- 账号密码登录、OAuth 扫码登录、按群隔离的独立账号；
- 返回聊天记录；
- 在后台删除或匿名化个人数据（用机器人的 `/data`）；
- 替别人绑定身份、替别人订阅通知；
- 修改密钥、端口、数据库等 `.env` 核心项。
