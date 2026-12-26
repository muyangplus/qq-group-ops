# Configuration

[中文](../CONFIGURATION.md) | English

Every setting, where it is written, its default value, and which tables hold the data.
For commands see the [command reference](./COMMANDS.md); for deployment and troubleshooting see [Operations and deployment](./OPERATIONS.md).

## Contents

- [Where settings are written](#where-settings-are-written)
- [Official bot](#official-bot)
- [Event channel](#event-channel)
- [Rate limits and reconnection](#rate-limits-and-reconnection)
- [Initial global super admin](#initial-global-super-admin)
- [Class index](#class-index)
- [Database](#database)
- [Logging and time zone](#logging-and-time-zone)
- [Platform settings (hot settings, `/config`)](#platform-settings-hot-settings-config)
- [Admin console and admin API](#admin-console-and-admin-api)
- [Security reminders](#security-reminders)

## Where settings are written

| | Core settings | Hot settings |
|---|---|---|
| Where | `.env` or system environment variables | Database |
| What | Secrets, database, initial global super admin, event channel and ports, logging, local paths | Retention periods, intervals, automatic updates, scheduled messages, console sessions and rate limits |
| How to change | Edit the file, then **restart** | `/config set <item> <value>` in a private message, or the console's 「配置」 (Settings) page; **takes effect immediately** |

```bash
cp .env.example .env
# edit .env and fill in core settings only
```

- The program reads `.env` from the **current working directory**. If a system environment variable has the same name, the system one wins.
- Do not write trailing comments. With `KEY=value # note`, the note becomes part of the value.
- `.env.example` is a template. It is committed to the repository and uploaded to the server, so **never put real credentials or domains in it**.
- Hot settings written in `.env` have no effect. The exception is upgrading from a version before 0.29.0, see [Moving settings](./OPERATIONS.md#moving-settings-from-env-to-the-database).

## Official bot

| Variable | Required | Description |
|---|---|---|
| `QQ_BOT_APP_ID` | Yes | AppID from the QQ Open Platform |
| `QQ_BOT_CLIENT_SECRET` | Yes | The bot's Client Secret |
| `QQ_BOT_TOKEN` | No | An existing access token. When set, the bot no longer fetches or refreshes one |
| `QQ_BOT_SANDBOX` | No | Whether to use the sandbox environment, default `false` |
| `QQ_BOT_CACHE_FILE` | No | Cache file for the access token and gateway address, default `data/qq-bot-cache.json`. Leave it empty to cache in memory only |

## Event channel

How the bot receives messages from QQ. Choose one. See [Event channel](./OPERATIONS.md#event-channel-websocket-or-webhook) for how to choose and switch.

| Variable | Default | Description |
|---|---|---|
| `EVENT_MODE` | `websocket` | `websocket` is a long-lived connection and needs no public address; with `webhook`, QQ pushes to this service |
| `WEBHOOK_PORT` | `3000` | Listening port. `.env.example` uses `8786` |
| `WEBHOOK_HOST` | `127.0.0.1` | Listening address; by default only a local reverse proxy can reach it |
| `WEBHOOK_PATH` | `/webhook/qq` | Callback path. It **must match the one entered on the Open Platform** |
| `WEBHOOK_SECRET` | empty | Key for callback signatures. When empty, `QQ_BOT_CLIENT_SECRET` is used |

The last four only matter when `EVENT_MODE=webhook`.

### Group messages without an @

The bot receives group messages without an `@` only after a QQ group administrator turns on 「接收所有消息」 (receive all messages) on the bot's profile page.
To check, send `/status` in the group and look at 「全量消息模式」 (all-messages mode), or look for `GROUP_MESSAGE_CREATE` in the log.
Which messages then get a reply is described in [Which group messages get a response](./COMMANDS.md#which-group-messages-get-a-response).

## Rate limits and reconnection

QQ limits how often a bot can fetch the gateway address, fetch an access token and send messages. The program has these protections built in, with nothing to configure.

| What | How it is handled |
|---|---|
| Access token | Uses the memory and disk cache first and refreshes 60 seconds early. On a 401 from QQ it refreshes and retries once |
| Gateway address | Cached and reused when reconnecting. Fetched again only after several failures with no successful connection ever. After being rate limited, no request for 60 seconds |
| Reconnection | Starts at 1 second and backs off to at most 60 seconds; waits 120 seconds when rate limited |
| Sending messages | At least 400 ms between two messages, and at most 5 waiting for QQ's answer at a time |
| Replies and notifications | Replies to the same group or person are sent one after another. Notifications and scheduled messages queue separately and do not delay replies (ADR-0109) |
| Send rejected for frequency | Waits 5 seconds and retries, at most 3 times |
| Number of replies | At most 5 replies to one private message; group replies are valid for 5 minutes. Beyond that the bot only logs and does not call QQ |

A failed send is only logged and does not affect later messages. Two kinds of log lines help when investigating:

```bash
# Is the gateway address being fetched repeatedly? Normally only on first start
grep '"url":"https://api.bot.qq.com/gateway"' logs/qq-group-ops.log

# Rate limit cooldowns and reconnections
grep -E 'cooling down|reconnect scheduled|rate limited' logs/qq-group-ops.log
```

## Initial global super admin

| Variable | Required | Description |
|---|---|---|
| `ADMIN_USER_IDS` | On first start | Official IDs of the initial global super admins, separated by commas. **Not QQ numbers** |

To get your own official ID:

1. Set `LOG_LEVEL` to `debug` in `.env` and start the bot.
2. Send the bot any private message.
3. In the log, find the line with `"type":"private_message"`. The value of `userId` is your official ID.
4. Put it in `ADMIN_USER_IDS`, set `LOG_LEVEL` back to `info`, and restart the bot.

- It is written once, only when the database has no global super admin. After that the database decides.
- Removing someone from this list does **not** revoke the role. Use `/perm revoke super`.
- See [Roles and permissions](./COMMANDS.md#roles-and-permissions).

## Class index

The classes, majors and colleges used by join review, personal profiles and event limits come from a class index. How answers are recognized is described in [Class index](./GROUP-RULES.md#class-index).

| Variable | Default | Description |
|---|---|---|
| `CLASS_INDEX_FILE` | `data/class-index.json` | The index file the bot reads |
| `CLASS_RAW_FILE` | `data/class.json` | Raw data exported from the school's system; only used to build the index |
| `CLASS_INDEX_YEARS` | `2022-2026` | Entry years to keep, also accepts `22-26`; only used to build the index |
| `CLASS_INDEX_SQLITE_FILE` | `data/class-index.sqlite` | SQLite file built at the same time, `-` to skip; only used to build the index |

```bash
pnpm class:index
```

Restart the bot after building a new index.

## Database

SQLite is the default and needs no configuration. Data is in `data/qq-group-ops.db`.

| Variable | Default | Description |
|---|---|---|
| `SQLITE_PATH` | `data/qq-group-ops.db` | Path of the SQLite file |
| `DATABASE_URL` | empty | Takes priority over `SQLITE_PATH` when set; values below |

| `DATABASE_URL` | Meaning |
|---|---|
| empty | Use `SQLITE_PATH` |
| `postgres://user:password@host:5432/dbname` | PostgreSQL |
| `sqlite:./data/qq-group-ops.db` | A specific SQLite file |
| `memory` or `sqlite::memory:` | In memory only, lost on restart; for debugging |

To try PostgreSQL locally, `pnpm db:up` starts one with Docker.

| | SQLite (default) | PostgreSQL (optional) |
|---|---|---|
| Deployment | One file, no other service | Needs a database service |
| Suits | One group, or small to medium size | Large data, or you already run PostgreSQL |
| Backup | The bot backs it up every day | Use `pg_dump`, see [Backup and restore](./OPERATIONS.md#backup-and-restore-postgresql) |

- With either database you can run **only one bot process**, because state is cached in memory.
- Switching databases does not move old data.
- Tables are created and upgraded at startup. There is nothing to do by hand.

### How data is written

- Reads come from memory. A change is made in memory and queued for the database, and is written **before the reply to the user** and **before exit**.
- A failed write is logged and does not affect later ones. `/status proc` shows how many failed.
- Audit records and join requests are fully loaded into memory at startup. The hot setting `auditLogRetentionDays` controls how many there are.

### Tables

| Table | Content |
|---|---|
| `identity_bindings` | Official IDs matched to QQ numbers and group numbers |
| `short_codes` | Short codes matched to official IDs |
| `permission_grants` | Granted roles |
| `user_profiles`, `user_public_profiles` | Personal profiles; QQ nicknames and avatar addresses |
| `class_aliases` | Aliases of classes, colleges and majors |
| `group_configs`, `group_keywords`, `group_settings` | Group rules and global rules; `group_settings` also holds scheduled messages and notification levels |
| `rule_changes` | History of rule changes |
| `group_message_modes` | All-messages mode of each group |
| `join_requests`, `join_lists` | Join requests; join rosters |
| `group_member_changes` | Members joining and leaving |
| `punishment_records`, `appeal_records` | Punishments, appeals |
| `blacklist_entries` | Group and global blacklists |
| `audit_records` | Audit records |
| `activities`, `activity_details`, `activity_settings`, `activity_groups` | Events, their short codes and limits, extra settings, target groups |
| `activity_registrations`, `activity_waitlist`, `activity_answers` | Sign-ups, waitlist, answers to sign-up questions |
| `activity_notifications`, `activity_subscriptions` | Deduplication and daily count of event notices; event subscriptions from old versions |
| `polls`, `poll_votes` | Polls, votes |
| `collect_forms`, `collect_form_submissions` | Forms, submissions |
| `feedback_tickets` | Reports and feedback |
| `private_faqs` | FAQ for private messages |
| `notification_subscriptions`, `notification_deliveries` | Notification subscriptions, delivery records |
| `menu_deliveries` | Record of first-contact menus sent |
| `platform_settings` | Hot settings that were changed |
| `admin_api_tokens` | One-time console sign-in tokens, stored as hashes only |

How long each kind of data is kept and what anonymization does is in [Data compliance](../DATA-COMPLIANCE.md) (Chinese).

### How group rules are stored

- Keywords, the warning text, a few switches and the mute duration are in `group_configs` and `group_keywords`. Other fields are in `group_settings`.
- Global rules are in the same tables with `group_id` set to `__default__`, and **only fields that were set are stored** (ADR-0072).
- Each field is looked up in the order group, global, built-in default. Restoring inheritance deletes the group's own value for that field.
- Schedules are stored in the field `schedules` and only replace values temporarily while a message is judged. Global schedules do not affect fields a group has set itself.

## Logging and time zone

| Variable | Default | Description |
|---|---|---|
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`; `pnpm dev` defaults to `debug` |
| `LOG_FILE` | `logs/qq-group-ops.log` | Log file, one JSON object per line. Leave it empty to write no file |
| `LOG_CONSOLE` | `true` | Whether to print to the console |
| `LOG_COLOR` | `auto` | `auto` depends on the terminal, `always` and `never` force it; `auto` respects `NO_COLOR` and `FORCE_COLOR` |
| `TZ` | `Asia/Shanghai` | Time zone for logs and times on cards. The database always stores UTC |

## Platform settings (hot settings, `/config`)

Defaults are in the code and changed values are in the database. There are two ways to change them, and both **take effect immediately**:

```text
/config                      # in a private message: current value and source of every item
/config set <item> <value>   # change one item; invalid values are rejected
/config clear <item>         # restore the default
```

Or use the console's 「配置」 (Settings) page. Either way only global super admins can do it, and every change is audited.

### Data retention

| Item | Default | Description |
|---|---|---|
| `rawMessageRetentionDays` | `0` | Days to keep the text of messages that triggered a punishment. `0` does not store it, `-1` keeps it forever. A group can set its own with `/rules set rawMessageRetentionDays` |
| `auditLogRetentionDays` | `180` | Days to keep audit records, punishments, handled join requests and similar. `-1` or `0` keeps them forever |
| `joinRequestTtlDays` | `7` | Days before an unhandled join request is marked expired. `0` never expires |
| `dbBackupIntervalHours` | `24` | Hours between SQLite backups, at most 720, `0` turns them off. PostgreSQL is not backed up |
| `dbBackupKeep` | `7` | How many backups to keep, 1–365 |

Expired data is cleaned up at startup and every 24 hours. Pending requests are never deleted, only marked expired.
When message text expires only the text is cleared; the punishment itself is kept for `auditLogRetentionDays`.

### Messages and notifications

| Item | Default | Description |
|---|---|---|
| `menuFirstPush` | `persistent` | Sending the menu on first private contact: `persistent` sends it once per person, `memory` starts over after each restart. `pnpm dev` uses `memory` on its first start |
| `newcomerGuideEnabled` | off | When someone adds the bot as a friend or brings it into a group, tell them privately what to do next (ADR-0110) |
| `digestHour` | `9` | Hour at which daily and weekly summaries are sent, 0–23 |
| `activityNotifyDailyLimit` | `3` | Event notices per person per day, `0` for no limit |
| `activityNotifyRatePerSecond` | `5` | Event notices per second; the rest wait in a queue. `0` for no limit |
| `appealHoldMinutes` | `15` | Minutes before an unhandled appeal passes to the next moderator, `0` never passes it on |
| `scheduledAnnounceEnabled` | off | Main switch for scheduled messages |
| `scheduledAnnounceHourlyLimit` | `6` | Scheduled messages per group per hour, `0` for no limit |
| `mentionEveryoneEnabled` | off | Whether events and scheduled messages may @ everyone. Confirm it works with `/testat all` before turning it on. Each event and each scheduled message still has its own switch |

QQ limits how many messages a bot can send on its own initiative. The two event notice limits keep you from using up that quota. Read the [official frequency rules](https://bot.q.qq.com/wiki/develop/api-v2/) (Chinese) before raising them.

### Intervals and automatic updates

| Item | Default | Description |
|---|---|---|
| `scanIntervalMs` | `60000` | How often periodic tasks are checked, in milliseconds. `0` **turns off every periodic task**, including cleanup, reminders and automatic updates |
| `joinSyncIntervalMs` | `600000` | How often join requests are compared with QQ, in milliseconds. `0` compares only on `/sync` |
| `deployCheckIntervalMs` | `60000` | How often to look for a new version, in milliseconds. `0` does not look |
| `deployRestartDelayMinutes` | `10` | Minutes between finding a new version and replacing and restarting. `0` updates right after the notice |
| `autoRestartOnDeploy` | on | Whether to update automatically when the wait is over. When off, you are still told, but have to press 「立即应用」 (Apply now) |
| `pullReleases` | off | Download new versions from the GitHub Release instead of relying on SSH uploads, see [Let the bot download it](./CD.md#let-the-bot-download-it) |

The update process is described in [Automatic releases](./CD.md#3-what-is-in-the-package-and-how-it-takes-effect).

### Admin console

| Item | Default | Description |
|---|---|---|
| `adminApiGroupLogin` | on | Whether group super admins, group admins and moderators can sign in. Turning it off immediately ends their sessions |
| `adminApiSessionTtlMinutes` | `720` | Minutes of inactivity before signing in again |
| `adminApiTokenTtlMinutes` | `10` | Minutes a sign-in link stays valid |
| `adminApiRateLimitPerMinute` | `60` | Requests per minute per session, `0` for no limit |

### Display

| Item | Default | Description |
|---|---|---|
| `displayTimezone` | `Asia/Shanghai` | Time zone for times on cards. Its default comes from `TZ` in `.env`, and restoring the default returns to it |
| `activityStatsFontUrl` | official Noto Sans SC address | Chinese font for event statistics images, downloaded only if the system has none. Leave it empty to use system fonts only. With any other address, only that address is used and `downloadMirror` is ignored |
| `downloadMirror` | `auto` | Which route to use when downloading the font and new versions from GitHub. `auto` measures the routes and picks the fastest, `direct` connects directly. You can also choose one mirror; then only that mirror is used, and an unreachable mirror is an error |

### Sources and limits

- 「来源」 (source) has three values: 「内置默认」 (built-in default), 「`.env` 默认」 (default from `.env`, only for `displayTimezone`) and 「已覆盖」 (changed).
- If a stored value cannot be read, the bot starts with the built-in default and marks the item in `/config`.
- Core settings such as secrets, ports, database, logging and paths can only be changed in `.env` with a restart. Neither `/config` nor the console can change them.

## Admin console and admin API

Off by default. When on, the bot process listens on one more local port, separate from the webhook port.
These are all core settings and can only be written in `.env`. See [Admin console](./OPERATIONS.md#admin-console) for turning it on and setting up a reverse proxy, and [Admin API](../ADMIN-API.md) (Chinese) for the endpoints.

| Variable | Default | Description |
|---|---|---|
| `ADMIN_API_ENABLED` | `false` | Starts only when `true` |
| `ADMIN_API_HOST` | `127.0.0.1` | Listening address, for a local reverse proxy only |
| `ADMIN_API_PORT` | `8787` | Listening port |
| `ADMIN_API_SESSION_SECRET` | none | **Required** when the console is on, at least 32 characters. It signs sessions; changing it signs everyone out |
| `ADMIN_API_COOKIE_SECURE` | `false` | Set to `true` when using HTTPS |
| `ADMIN_API_PUBLIC_BASE_URL` | empty | The address browsers use, for building sign-in links. When empty, the token has to be pasted by hand |
| `ADMIN_API_ALLOWED_OPENIDS` | empty | Only these official IDs may get a sign-in link, separated by commas. Empty means moderators and above |
| `ADMIN_API_TOKENS` | empty | Long-lived tokens for scripts; format in [machine tokens](../ADMIN-API.md#机器令牌e1-e) (Chinese) |
| `ADMIN_API_WEB_DIR` | `web/dist` | Directory of the console's files, served by the bot. Set it to an empty value to serve them with nginx |

Generate a session secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Security reminders

- Do not commit `.env`, and do not post the Client Secret, tokens or database passwords in issues or logs.
- In production, use Docker secrets or your platform's secret management.
- No hot setting is a credential. Being able to change settings does not mean being able to see secrets: the API and the pages only show whether a secret is set.
