# Operations and deployment

[中文](../OPERATIONS.md) | English

How to run the bot long term, upgrade it and back it up once it is installed, and what to check when something goes wrong. For a first install, see [Installation](../../README.en.md#installation).
Every setting is described in [Configuration](./CONFIGURATION.md), automatic releases in [Automatic releases](./CD.md), and the steps to verify a deployment in the [acceptance checklist](../ACCEPTANCE.md) (Chinese).

## Contents

- [Working directory and common commands](#working-directory-and-common-commands)
- [Run it with systemd](#run-it-with-systemd)
- [Deploy with Docker Compose](#deploy-with-docker-compose)
- [Event channel: WebSocket or webhook](#event-channel-websocket-or-webhook)
- [Admin console](#admin-console)
- [Upgrade](#upgrade)
- [Backup and restore (SQLite)](#backup-and-restore-sqlite)
- [Backup and restore (PostgreSQL)](#backup-and-restore-postgresql)
- [Run only one process](#run-only-one-process)
- [Emergency: make the bot stop](#emergency-make-the-bot-stop)
- [Startup checks, degraded features and rollback](#startup-checks-degraded-features-and-rollback)
- [Periodic tasks](#periodic-tasks)
- [Event statistics images (optional)](#event-statistics-images-optional)
- [Manual recovery of package deployments](#manual-recovery-of-package-deployments)
- [Moving settings from `.env` to the database](#moving-settings-from-env-to-the-database)
- [Troubleshooting](#troubleshooting)

## Working directory and common commands

> **Note**: always start from the repository root. `.env`, `data/` and `logs/` are looked up in the current working directory. Starting somewhere else creates a second set, which looks like lost data.

Common commands:

| Command | Purpose |
|---|---|
| `pnpm dev` | Local development; restarts on code changes, logs at `debug` by default |
| `pnpm build` | Compile to `dist/` |
| `pnpm start` | Run the compiled program |
| `pnpm class:index` | Build the class index used by join review |
| `pnpm db:up` | Start PostgreSQL with Docker, optional |

Without QQ credentials the program only initializes, does not connect to QQ, and exits normally. You can use this to check in an empty directory that it starts:

```bash
mkdir -p /tmp/qqops-smoke && cd /tmp/qqops-smoke
ADMIN_USER_IDS=10001 node /path/to/qq-group-ops/dist/main.js; echo "exit code $?"
```

## Run it with systemd

The bot does not come back by itself after the server reboots. For long-term use, hand it to systemd or Docker.

1. Create a dedicated user and put the program in a directory that user can write to, such as `/opt/qq-group-ops`.
2. Create `/etc/systemd/system/qqops.service`, adjusting paths and user name:

   ```ini
   [Unit]
   Description=QQ Group Ops
   After=network-online.target
   Wants=network-online.target

   [Service]
   Type=simple
   User=qqops
   WorkingDirectory=/opt/qq-group-ops
   ExecStart=/usr/bin/node dist/main.js
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```

3. Start it and enable it at boot:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now qqops
   sudo systemctl status qqops
   ```

- `WorkingDirectory` must be the program directory. Automatic updates and data files depend on it.
- Logs are in `logs/qq-group-ops.log`, or use `journalctl -u qqops -f`.
- Once systemd runs the bot, do not start another copy any other way. See [Run only one process](#run-only-one-process).

## Deploy with Docker Compose

The commands to install and start it are in [Installation](../../README.en.md#installation).

- Data is in the mounted `./data` and survives deleting the container. To upgrade, run `up -d --build` again.
- For PostgreSQL, fill in `POSTGRES_PASSWORD` in `.env`, set `DATABASE_URL` to `postgres://…`, then run `docker compose --profile postgres up -d`.
- The image contains **only the backend**, without the console's web files or the script that builds the class index. For the console, build it locally and mount `web/dist` into the container, or serve it with nginx. Build the class index locally and put it in `./data`.
- **No ports are published** by default. For the webhook or the console, add `ports`, set `WEBHOOK_HOST` or `ADMIN_API_HOST` to `0.0.0.0`, and put an HTTPS reverse proxy in front.
- Docker restarts the container when it exits. Do not add another supervisor.

## Event channel: WebSocket or webhook

| | WebSocket (default) | Webhook |
|---|---|---|
| Public address | Not needed; works on a home connection | **Requires** a public HTTPS domain |
| Setup | None | Edit `.env` and enter the callback address on the Open Platform |
| Order of events | As QQ pushes them | Events from one person are handled in order; different people are handled in parallel, at most 8 at a time (ADR-0109) |

Either way you can run only one bot process, and you **cannot use both at once**, or every message is handled twice.

To switch to webhook:

1. Edit `.env`:

   ```bash
   EVENT_MODE=webhook
   WEBHOOK_PORT=8786
   # only a local reverse proxy can reach it
   WEBHOOK_HOST=127.0.0.1
   # must match the Open Platform
   WEBHOOK_PATH=/webhook/qq
   # empty: use QQ_BOT_CLIENT_SECRET
   WEBHOOK_SECRET=
   ```

2. Have the reverse proxy forward `https://<your domain>/webhook/qq` to `127.0.0.1:8786`, **passing headers and body through unchanged**.
3. Restart the bot. The log should show `webhook gateway listening` and `event gateway started`.
4. Enter the same callback address on the Open Platform and save. QQ sends one validation request; `webhook url validation answered` in the log means it passed.

### Callback validation fails

Validation and real events use the same key pair, derived from the bot's Client Secret with the official algorithm. Check in this order:

1. Is `WEBHOOK_SECRET` or `QQ_BOT_CLIENT_SECRET` the **Client Secret**, not the AppID or the token?
2. Does the reverse proxy alter `X-Signature-Ed25519`, `X-Signature-Timestamp` or the body?
3. Is the address on the Open Platform identical to `WEBHOOK_PATH`, including any trailing slash?

| Symptom | Check first |
|---|---|
| Events arrive but the bot does not answer | Whether the log has `webhook request rejected: bad signature`. If so, go through the three points above |
| Messages are handled twice | Whether two processes are running, or WebSocket is on as well |
| Nothing arrives | Whether the reverse proxy forwards this path, the HTTPS certificate is valid, and the Open Platform saved the address |

## Admin console

The console has two parts: the admin API inside the bot process, and the web pages in `web/`. It is off by default.
See the [admin console guide](./ADMIN-BACKEND.md) for what it can do and [Admin API](../ADMIN-API.md) (Chinese) for the endpoints.

### Turn it on

If you installed from source as described in the README, build the web pages once; the output is in `web/dist`. Release packages from automatic deployment already include them:

```bash
pnpm web:install && pnpm web:build
```

Then:

1. Add to `.env`:

   ```bash
   ADMIN_API_ENABLED=true
   ADMIN_API_SESSION_SECRET=<random string of at least 32 characters>
   ADMIN_API_PUBLIC_BASE_URL=https://ops.example.com
   ADMIN_API_COOKIE_SECURE=true
   ```

2. Set up the reverse proxy as described in the next section.
3. Restart the bot and confirm the API answers:

   ```bash
   curl -s http://127.0.0.1:8787/healthz
   ```

4. Message the bot privately with `/admin login` and open the link.

- The console starts and stops with the bot. There is no separate service.
- Keep the listening address at `127.0.0.1` and let the reverse proxy add HTTPS. Do not expose it directly.
- If the port is taken, only a log line is written and the bot keeps receiving messages.
- With the `memory` database the console does not start.

If the bot cannot receive private messages, create a sign-in token on the server:

```bash
pnpm admin:token --user=<official ID>
```

### Reverse proxy

The bot serves both the pages and the API, so forward the whole domain to it:

```nginx
server {
  listen 443 ssl;
  server_name ops.example.com;
  # ssl_certificate / ssl_certificate_key ...

  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 8m;   # for scheduled message images; nginx allows only 1m by default
  }
}
```

To let nginx serve the pages itself, set `ADMIN_API_WEB_DIR` to an empty value and replace the `location` above with:

```nginx
  root /opt/qq-group-ops/web/dist;
  location / {
    try_files $uri $uri/ /index.html;
  }

  location ~ ^/(api|auth|healthz) {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 8m;
  }
```

The pages and the API **must share one domain**, or the session cannot be kept.

With automatic deployment, the web files are uploaded with each release package, so nothing is built on the server. If you prefer not to build on the server, build locally and copy `web/dist` to the same place in the program directory.

### Read-only inspection

`pnpm admin:api` starts a separate, read-only admin API. Use it to look at status and audit records without touching the bot.

- Every change returns 503.
- It uses the same port by default. If the bot's console is already on, choose another: `ADMIN_API_PORT=8788 pnpm admin:api`.
- If the inspection process takes the port first, the bot still runs, but that port is read-only.

### Console troubleshooting

| Symptom | Cause and fix |
|---|---|
| `/healthz` cannot be reached | `ADMIN_API_ENABLED` is off, the port is taken, or the database is `memory`. Look for 「管理 API 监听失败」 (admin API failed to listen) in the startup log |
| Sign-in shows `invalid_token` | The link was used, is older than 10 minutes, or was copied incompletely. Send `/admin login` again |
| Sign-in shows `no_access`, or `access_revoked` appears during use | The person no longer has a role in any group, or `adminApiGroupLogin` is off |
| `forbidden` | Not enough permission. Levels per endpoint are in [Permissions](../ADMIN-API.md#3-权限) (Chinese) |
| `csrf` | A script did not send `X-Admin-Request: 1` |
| `conflict` | Someone already handled this request or appeal |
| `rate_limited` | Too fast. Sign-in allows 10 per minute; everything else is limited by `adminApiRateLimitPerMinute` |
| `unavailable` | You are connected to the read-only inspection port |
| You want to sign everyone out now | Restart the bot, or change `ADMIN_API_SESSION_SECRET` |

The console disconnects for a few seconds during a restart or automatic update. Sign in again afterwards.

## Upgrade

There are two ways to update automatically. Both tell you privately before replacing the program and restarting:

- **Download from this project**: if you run unmodified code, send the bot `/config set pullReleases on` privately. It then downloads new versions by itself, see [Let the bot download it](./CD.md#let-the-bot-download-it).
- **Publish your own**: if you changed the code, set up [automatic releases](./CD.md) in your own repository. Publishing a Release then updates the server.

Do not use either with Docker: recreating the container goes back to the version in the image. Pull the new code and run `docker compose up -d --build bot` again.

To update by hand:

```bash
git fetch --tags && git checkout v<version>
pnpm install --frozen-lockfile
rm -f dist/build-info.json     # left by automatic updates; if kept, the old version number is shown
pnpm build
node dist/main.js --check      # only checks that it can start
sudo systemctl restart qqops
```

If you use the console, also run `pnpm web:install && pnpm web:build` when building.

- Back up the database first. Going back to the old program does not undo changes to the data.
- Automatic updates do not update dependencies. When a new version changes them, install them separately, see [What is in the package and how it takes effect](./CD.md#3-what-is-in-the-package-and-how-it-takes-effect).
- The [changelog](../../CHANGELOG.md) (Chinese) lists what to watch for in each version.
- After upgrading from a very old version, send `/migrate` once in a private message to see whether old data needs converting.

## Backup and restore (SQLite)

### Automatic backup

By default the bot makes a backup every 24 hours and keeps the latest 7 in `data/backups/`, named like `qq-group-ops-auto_20260101_030000.db` (ADR-0083).

- Change the interval with the hot setting `dbBackupIntervalHours` and the number kept with `dbBackupKeep`.
- Send `/status proc` and look at the 「定时备份」 (scheduled backup) line to confirm it is working.
- **Backups are on the same disk as the database** and are lost with it if the disk fails or the server is reinstalled. Copy important data to another machine.
- Content anonymized with `/data` stays in old backups until they are replaced.
- Images of scheduled messages are not in the backup. When you move servers, copy `data/announcement-images/` too.

A backup is also made automatically before `/migrate` runs, next to the database file.

### Manual backup

You do not need to stop the bot:

```bash
mkdir -p backup
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('data/qq-group-ops.db',{readOnly:true});db.exec(\"VACUUM INTO 'backup/qqops-$(date +%Y%m%d_%H%M%S).db'\");db.close()"
```

This produces one complete file. The target must not exist yet, which is why the name includes the time.

> **Note**: do not copy `data/qq-group-ops.db` directly while the bot is running. Recent changes may still be in the `-wal` file next to it, and copying only one file loses data.

### Restore

> **Note**: stop the bot first, or the database will be corrupted.

```bash
sudo systemctl stop qqops
cp data/qq-group-ops.db data/qq-group-ops.db.before-restore          # keep the current one, just in case
rm -f data/qq-group-ops.db-wal data/qq-group-ops.db-shm
cp backup/qqops-<time>.db data/qq-group-ops.db
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('data/qq-group-ops.db');console.log(db.prepare('PRAGMA integrity_check').get());db.close()"
sudo systemctl start qqops
```

The check must say `ok`. Then compare the row counts of one or two tables with those at backup time. If the backup consists of three files (`.db`, `-wal`, `-shm`), put all three back.

**Practice a restore now and then**: copy a backup to a temporary directory, run the check command on the copy, and delete it. This does not stop the bot or touch live data.

## Backup and restore (PostgreSQL)

The bot does not back up PostgreSQL. Use the official tools. The example uses the `db` service from the compose file; adjust the user and database name to your `.env`.
If the database is elsewhere, drop `docker compose exec -T db` and add `-h` and `-p`.

```bash
# Back up without stopping the bot
mkdir -p backup
docker compose exec -T db pg_dump -U qqbot -d qq_group_ops -Fc > backup/qqops-$(date +%Y%m%d_%H%M%S).dump

# Restore: stop the bot first; any error rolls everything back
docker compose stop bot
docker compose exec -T db pg_restore -U qqbot -d qq_group_ops \
  --clean --if-exists --single-transaction --exit-on-error < backup/qqops-<time>.dump
docker compose up -d bot
```

After restoring, compare the row counts of one or two tables with those at backup time.

## Run only one process

**Only one bot** may run from a program directory. Two at once would reply twice, send scheduled messages twice and change the same database at the same time.

At startup the program checks `data/bot-instance.lock` and refuses to start if a copy is already running, logging `duplicate bot instance detected`.
To see how many are running:

```bash
ps -ef | grep "dist/main.js" | grep -v grep     # there should be exactly one line
```

If there are two, find out what started each one. Keep one way of starting it, such as systemd, and stop the other.

## Emergency: make the bot stop

If the bot sends wrong messages, punishes by mistake or floods a group, stop it first and investigate afterwards. A global super admin messages it privately:

| What you want | Send | How to resume |
|---|---|---|
| Quiet for now, program keeps running (recommended) | `/stop 30m`, or `2h`, `1d` | Resumes by itself, or send `/start` |
| Quiet until told otherwise | `/stop forever` | Send `/start` |
| Stop the process | `/stop`, then 「确认停止」 (confirm stop) | If systemd or Docker restarts it, it stays silent until `/start`. Without a supervisor, start it by hand |

- The silent state is in `data/stop-state.json` and survives restarts and updates.
- To stop the process completely, use `systemctl stop qqops`.
- What happens during silence is described in [Stop and silence](./COMMANDS.md#stop-and-silence-stop-start).

## Startup checks, degraded features and rollback

### A feature fails to load

Features load separately at startup. If one fails, only that one is unavailable: its commands answer 「功能不可用」 (feature unavailable) with the reason, and everything else works.
After fixing the data, press 「重试加载」 (retry loading) in `/status proc` or on the notice card. No restart is needed.

If a feature fails to load or a data migration fails at startup, global super admins subscribed to 「启动报告」 (startup report) get a private message. They are subscribed by default.

### Checks before a restart or update

`/restart` and automatic updates both check that the new program can start before the old one exits:

1. The old program finishes writing its data, then runs `node dist/main.js --check`. This only initializes: it does not connect to QQ, send messages or change business data.
2. **If it passes**, a restart helper is launched, the old program exits, and the helper starts the new one.
3. **If it fails**, the old program **keeps running**, moves the broken files to `data/dist-broken/`, restores the last version that started, and tells you 「重启已取消」 (restart cancelled).

- An automatic update tries a broken version only once. Manual `/restart` has no limit and checks again each time.
- After each successful start, one copy of the current program is kept in `data/dist-backup/`.
- Rollback does **not include dependencies**. If the new version changed them, fix `node_modules` by hand.
- The result of the check is in `data/startup-check.json`. If the new program exits right after starting, the reason is in `data/restart-failed.json`.

## Periodic tasks

All periodic tasks share one timer that checks every 60 seconds by default. Change it with the hot setting `scanIntervalMs`; `0` turns everything off.

| Task | How often |
|---|---|
| Event reminders, scheduled messages, poll deadlines, daily and weekly summaries, appeal hand-over, expiry and overdue reminders of requests | Every check |
| Lift expired blacklist entries and roles, delete expired join lists | Every check |
| Tell subscribers of 「启动报告」 when data cannot be written to the database (ADR-0112) | Every check, at most once every 6 hours |
| Look for a new version delivered to the server | Every 60 seconds, `deployCheckIntervalMs` |
| Download a new version from the GitHub Release | Every 10 minutes, only with `pullReleases` on |
| Compare join requests with QQ | Every 10 minutes, `joinSyncIntervalMs` |
| Back up SQLite | Every 24 hours, `dbBackupIntervalHours` |
| Clean up expired data | Every 24 hours |

Tasks run one after another, and an error in one does not affect the others. The console's 「运行状态」 (Status) page shows when each last ran.

## Event statistics images (optional)

Statistics images need a drawing component and a Chinese font. If either is missing the bot sends text instead, and events themselves are not affected.

```bash
pnpm add --lockfile-only @napi-rs/canvas
pnpm install --prod
```

Restart the bot afterwards. Reinstalling dependencies from a newer `package.json` removes this component, so install it again then.

The program looks for a Chinese font on the system first. If there is none, it downloads Noto Sans SC (about 16 MB) into `data/fonts/`.

- By default it picks the fastest of a direct GitHub connection and several mirrors, and verifies the file afterwards. To use one route only, change the hot setting `downloadMirror`.
- After you press 「统计图片」 (statistics image), it waits at most 10 seconds. If the font is not ready, it sends text; try again a little later.
- If the download fails, the reason is shown at the bottom of the text statistics. Pressing the button again retries.
- The mirror list comes from the author's website, at most once every 6 hours. If it cannot be fetched, the built-in list is used.
- To use another font, set `activityStatsFontUrl` to its address.

## Manual recovery of package deployments

An automatic release uploads two files to `incoming/` on the server, or the bot downloads them there itself. The bot then verifies, replaces and restarts. How it works is in [What is in the package and how it takes effect](./CD.md#3-what-is-in-the-package-and-how-it-takes-effect).
This section covers what to do by hand when that process is unavailable.

The files involved are all in the program directory:

| Location | Content |
|---|---|
| `incoming/deploy-<version>.tgz` | The package |
| `incoming/deploy-<version>.json` | Delivery marker with version, sha256 and build fingerprint. Its presence means the package is fully uploaded |
| `incoming/*.cancelled-*` | Packages you cancelled |
| `incoming/*.failed-*` | Packages that failed verification |
| `data/packages/` | The last 3 packages used, for rollback |
| `data/deploy-state.json` | Current and previous version |
| `data/deploy-receipt.json` | Result of the latest update and the reason for any failure |
| `data/release-pull.json` | The last package handled when the bot downloads by itself; the same package is not downloaded again |

### First install, or upgrading from before 0.29.0

If the server does not yet have a program that can update itself, unpack by hand the first time. Download `deploy-<version>.tgz` from the Release page into `incoming/` first:

```bash
cd /path/to/qq-group-ops
mkdir -p /tmp/new-release
tar -xzf incoming/deploy-<version>.tgz -C /tmp/new-release
rm -rf dist web/dist scripts && mkdir -p web
mv /tmp/new-release/dist /tmp/new-release/scripts .
mv /tmp/new-release/web/dist web/
node dist/main.js --check          # if it passes, start the bot the usual way
```

- The package contains neither dependencies nor `package.json`. On a first install, copy `package.json`, `pnpm-lock.yaml` and `pnpm-workspace.yaml` from the same version of the repository and run `pnpm install --prod`.
- A version installed by hand is not in `data/packages/`, so there is nothing to roll back to after the next automatic update. Back up the program directory and the database before updating.

### Apply a package by hand

1. Put the `.tgz` and `.json` files in `incoming/`, **the `.json` last**.
2. Compare the sha256 values. They must match:

   ```bash
   sha256sum incoming/deploy-<version>.tgz
   grep -o '"sha256":[^,]*' incoming/deploy-<version>.json
   ```

   The Release page only has the `.tgz`. Compare the computed value with the SHA-256 shown there for the file, then write the `.json` yourself:

   ```json
   { "version": "<version>", "sha256": "<sha256>" }
   ```

3. Within about a minute the bot messages you 「发现新版本」 (new version found). Press 「立即应用」 (apply now) to update at once, or 「取消自动应用」 (cancel) to drop the package.
4. Check the result:

   ```bash
   cat data/deploy-receipt.json
   ```

To use a cancelled package after all, publish it again or rename both files back.

### Roll back by hand

**Try the button first**: 「回滚上一版本」 (roll back) on the `/status proc` card, or 「回滚到 vX」 (roll back to vX) on the console's 「运行状态」 (Status) page. It applies the previous package in `data/packages/` with the same verification.

If the bot no longer starts and there is no button to press, follow [First install](#first-install-or-upgrading-from-before-0290) with the previous version's package from `data/packages/`.
Both ways replace only the program. They do not revert the database.

### Confirm that an update took effect

A new version number does not prove every file was replaced. Send `/status proc` and compare 「构建自证」 (build identity) with 「磁盘产物」 (files on disk), or compare on the server:

```bash
curl -s http://127.0.0.1:8787/healthz | grep -o '"distFingerprint":"[^"]*"'    # what is running
grep -o '"distFingerprint": *"[^"]*"' dist/build-info.json                      # what is on disk
```

If the two fingerprints differ, the program was replaced but not restarted, or not replaced completely. Look at `data/deploy-receipt.json`, then publish again.

## Moving settings from `.env` to the database

You only need this when upgrading from a version **before 0.29.0**. Retention periods, intervals, automatic updates, scheduled messages and console sessions used to be in `.env` and are now in the database.

1. Back up the `.env` in use.
2. Upgrade and start normally once. The program imports the old values from `.env` and sends global super admins a card titled 「配置已从 .env 导入」 (settings imported from .env):
   - 「已导入」 (imported): the value is in the database and works as before.
   - 「与内置默认值相同」 (same as the built-in default): nothing to store.
   - 「已忽略」 (ignored): the database already had a changed value, which wins.
   - 「未导入」 (not imported): the value was invalid and the default is in use. Set it again.
3. Once everything looks right, delete those lines from `.env`. The items are listed in [Platform settings](./CONFIGURATION.md#platform-settings-hot-settings-config).

- Keep `TZ` in `.env`. It decides the time zone of the log.
- The import happens only once, and `--check` does not trigger it.
- If a change to `.env` has no effect, send `/config` and look at the item's 「来源」 (source).

## Troubleshooting

| Symptom | Check first |
|---|---|
| The bot ignores people | Whether `/status proc` shows 「停机 / 静默」 (stopped / silent). Whether the person is an ordinary member: [members only get answers in private messages](./COMMANDS.md#which-group-messages-get-a-response) |
| Commands without an @ do nothing in a group | Whether a QQ group administrator turned on 「接收所有消息」 on the bot's profile page |
| It exits right after starting | The last lines of the log. Common causes: missing QQ credentials, another copy running, `ADMIN_API_SESSION_SECRET` not set |
| Data seems to be gone | Whether it was started from another directory; whether `DATABASE_URL` or `SQLITE_PATH` changed |
| A change to `.env` has no effect | Whether you restarted; whether it is a hot setting, which has to be changed with `/config` |
| Notifications do not arrive | Whether you subscribed in `/notify`; try `/notify test`; whether the bot's own messages are blocked in QQ |
| Recall, mute or kick fails | Whether the bot is a QQ group administrator; whether QQ enabled that ability for it. The log has the reason |
| The webhook receives nothing | [Callback validation fails](#callback-validation-fails) |
| The console does not open or let you in | [Console troubleshooting](#console-troubleshooting) |
| A release was published but nothing updated | [Release troubleshooting](./CD.md#6-troubleshooting) |
