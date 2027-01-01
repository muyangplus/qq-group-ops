# 运维与部署

中文 | [English](./en/OPERATIONS.md)

装好之后怎么长期运行、升级和备份，以及出问题时怎么查。第一次安装见[安装](../README.md#安装)。
配置项逐项说明见[配置说明](./CONFIGURATION.md)，自动发布见[自动发布](./CD.md)，上线后的验收步骤见[真实环境验收清单](./ACCEPTANCE.md)。

## 目录

- [启动目录与常用命令](#启动目录与常用命令)
- [用 systemd 长期运行](#用-systemd-长期运行)
- [用 Docker Compose 部署](#用-docker-compose-部署)
- [事件通道：WebSocket 还是 Webhook](#事件通道websocket-还是-webhook)
- [管理后台](#管理后台)
- [升级](#升级)
- [备份与恢复（SQLite）](#备份与恢复sqlite)
- [备份与恢复（PostgreSQL）](#备份与恢复postgresql)
- [只跑一份进程](#只跑一份进程)
- [应急：让机器人先停手](#应急让机器人先停手)
- [启动自检、降级与回滚](#启动自检降级与回滚)
- [周期任务](#周期任务)
- [活动统计图片（可选）](#活动统计图片可选)
- [手工救急：包化部署](#手工救急包化部署)
- [配置搬家：`.env` → 系统配置](#配置搬家env--系统配置)
- [排障速查](#排障速查)

## 启动目录与常用命令

> **注意**：必须在仓库根目录启动。`.env`、`data/`、`logs/` 都按当前工作目录找，换个目录启动会另建一份，看起来像数据丢了。

常用命令：

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 本地开发，改代码自动重启，日志默认 `debug` |
| `pnpm build` | 编译到 `dist/` |
| `pnpm start` | 运行编译后的程序 |
| `pnpm class:index` | 生成班级索引，入群审核用 |
| `pnpm db:up` | 用 Docker 启动 PostgreSQL，可选 |

没填 QQ 凭据时，程序只做初始化，不连接 QQ，然后正常退出。可以借此在一个空目录里检查程序能不能启动：

```bash
mkdir -p /tmp/qqops-smoke && cd /tmp/qqops-smoke
ADMIN_USER_IDS=10001 node /path/to/qq-group-ops/dist/main.js; echo "退出码 $?"
```

## 用 systemd 长期运行

机器人不会在服务器重启后自己起来，长期运行要交给 systemd 或 Docker。

1. 建一个专用用户，把程序放在它有写权限的目录，例如 `/opt/qq-group-ops`；
2. 新建 `/etc/systemd/system/qqops.service`，路径和用户名按实际改：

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

3. 启动，并设成开机自动启动：

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now qqops
   sudo systemctl status qqops
   ```

- `WorkingDirectory` 必须是程序目录，自动更新和数据文件都依赖它。
- 日志在 `logs/qq-group-ops.log`，也可以用 `journalctl -u qqops -f` 看。
- 用了 systemd 就不要再用别的方式另起一份，见[只跑一份进程](#只跑一份进程)。

## 用 Docker Compose 部署

安装和启动的命令见[安装](../README.md#安装)。

- 数据在挂载的 `./data` 里，删掉容器不会丢。升级时重新执行 `up -d --build`。
- 想用 PostgreSQL：在 `.env` 里填 `POSTGRES_PASSWORD`，把 `DATABASE_URL` 设成 `postgres://…`，再执行 `docker compose --profile postgres up -d`。
- 镜像**只有后端**，没有后台网页，也没有生成班级索引的脚本。需要后台网页时，在本机构建后把 `web/dist` 挂进容器，或改由 nginx 提供。班级索引在本机生成后放进 `./data`。
- 默认**不开放端口**。要用 Webhook 或后台，自己加 `ports`，把 `WEBHOOK_HOST` 或 `ADMIN_API_HOST` 设成 `0.0.0.0`，外面再加带 HTTPS 的反向代理。
- 容器退出后由 Docker 自动拉起，不要再叠加别的守护程序。

## 事件通道：WebSocket 还是 Webhook

| | WebSocket（默认） | Webhook |
|---|---|---|
| 公网入口 | 不需要，家用宽带也能跑 | **必须有**公网 HTTPS 域名 |
| 配置 | 不用配 | 改 `.env`，并在开放平台后台填回调地址 |
| 事件顺序 | 按 QQ 推送的顺序 | 同一个人的事件按顺序处理，不同人的同时处理，最多 8 个（ADR-0109） |

两种方式都只能跑一个机器人进程，也**不能同时开**，否则同一条消息会处理两次。

切换到 Webhook：

1. 改 `.env`：

   ```bash
   EVENT_MODE=webhook
   WEBHOOK_PORT=8786
   # 只让本机的反向代理访问
   WEBHOOK_HOST=127.0.0.1
   # 必须和开放平台后台填的一致
   WEBHOOK_PATH=/webhook/qq
   # 留空就用 QQ_BOT_CLIENT_SECRET
   WEBHOOK_SECRET=
   ```

2. 让反向代理把 `https://<你的域名>/webhook/qq` 转发到 `127.0.0.1:8786`，**请求头和请求体都要原样转发**；
3. 重启机器人，日志应出现 `webhook gateway listening` 和 `event gateway started`；
4. 在开放平台后台填同一个回调地址并保存。QQ 会发一次校验请求，日志出现 `webhook url validation answered` 就是通过了。

### 回调校验不通过

校验和正式推送用同一对密钥，由机器人的 Client Secret 生成，算法和官方一致，不用怀疑算法。按顺序查：

1. `WEBHOOK_SECRET` 或 `QQ_BOT_CLIENT_SECRET` 填的是不是 **Client Secret**，不是 AppID 或 Token；
2. 反向代理有没有改动 `X-Signature-Ed25519`、`X-Signature-Timestamp` 或请求体；
3. 开放平台后台的地址和 `WEBHOOK_PATH` 是否完全一致，包括结尾有没有斜杠。

| 现象 | 先看 |
|---|---|
| 事件进来但机器人不回 | 日志有没有 `webhook request rejected: bad signature`，有就按上面三条查 |
| 同一条消息处理两次 | 是不是跑了两份进程，或同时开着 WebSocket |
| 完全收不到 | 反向代理有没有转发这个路径，HTTPS 证书是否有效，开放平台后台有没有保存成功 |

## 管理后台

管理后台分两部分：机器人进程里的管理 API，和 `web/` 里的网页。默认关闭。
能做什么见[管理后台功能对照](./ADMIN-BACKEND.md)，接口见[管理 API](./ADMIN-API.md)。

### 打开后台

按 README 从源码安装的，先构建一次网页，产物在 `web/dist`；自动发布的部署包已经带了，不用做：

```bash
pnpm web:install && pnpm web:build
```

然后：

1. 在 `.env` 里加上：

   ```bash
   ADMIN_API_ENABLED=true
   ADMIN_API_SESSION_SECRET=<至少 32 个字符的随机串>
   ADMIN_API_PUBLIC_BASE_URL=https://ops.example.com
   ADMIN_API_COOKIE_SECURE=true
   ```

2. 配好反向代理，见下一节；
3. 重启机器人，确认接口能访问：

   ```bash
   curl -s http://127.0.0.1:8787/healthz
   ```

4. 私信机器人 `/admin login`，点开链接登录。

- 后台随机器人一起启动和停止，不用单独的服务。
- 监听地址保持 `127.0.0.1`，由反向代理加上 HTTPS，不要直接对外开放。
- 端口被占用时只记一条日志，机器人照常收消息。
- 数据库用 `memory` 时后台不会启动。

机器人收不到私信时，在服务器上生成登录令牌：

```bash
pnpm admin:token --user=<官方ID>
```

### 配置反向代理

机器人会同时提供网页和接口，所以把整个域名转给它就行：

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
    client_max_body_size 8m;   # 定时发言上传图片用，nginx 默认只有 1m
  }
}
```

想让 nginx 直接提供网页，就把 `ADMIN_API_WEB_DIR` 设成空值，再把上面的 `location` 换成：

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

网页和接口**必须用同一个域名**，否则登录状态保存不下来。

用自动发布时，网页文件随部署包一起上传，服务器上不用构建。不想在服务器上构建时，也可以在本机构建，再把 `web/dist` 传到程序目录的同一位置。

### 只读巡检

`pnpm admin:api` 单独启动一个只读的管理 API，适合不想动机器人、只想看状态和审计的时候。

- 所有修改操作都会返回 503。
- 它默认用同一个端口。机器人的后台已经开着时，要换一个：`ADMIN_API_PORT=8788 pnpm admin:api`。
- 如果巡检先占了端口，机器人照常运行，但那个端口上只能看不能改。

### 后台排障

| 现象 | 原因和处理 |
|---|---|
| `/healthz` 连不上 | `ADMIN_API_ENABLED` 没开、端口被占用，或数据库是 `memory`。看启动日志里有没有「管理 API 监听失败」 |
| 登录提示 `invalid_token` | 链接用过了、超过 10 分钟，或复制时漏了字符。重新发 `/admin login` |
| 登录提示 `no_access`，或用着用着提示 `access_revoked` | 这个人在任何群里都没有权限了，或 `adminApiGroupLogin` 关着 |
| 提示 `forbidden` | 权限不够。各接口的门槛见[权限](./ADMIN-API.md#3-权限) |
| 提示 `csrf` | 脚本调用时没带 `X-Admin-Request: 1` |
| 提示 `conflict` | 这条申请或申诉已经有人处理了 |
| 提示 `rate_limited` | 操作太快。登录每分钟最多 10 次，其他操作的上限是 `adminApiRateLimitPerMinute` |
| 提示 `unavailable` | 连到了只读巡检的端口 |
| 想让所有人立刻下线 | 重启机器人，或换掉 `ADMIN_API_SESSION_SECRET` |

重启或自动更新时后台会断开几秒，之后要重新登录。

## 升级

有两种自动更新的办法，都会先私信提醒，再替换和重启：

- **从本项目下载**：没改过代码的，私信机器人 `/config set pullReleases on`，以后有新版本就自己下载，见[让机器人自己下载](./CD.md#让机器人自己下载)；
- **自己发布**：改过代码的，在自己的仓库里配好[自动发布](./CD.md)，发布 Release 就会更新。

用 Docker 安装的不要用这两种，容器重建后会回到镜像里的版本。拉取新代码后重新执行 `docker compose up -d --build bot`。

手工更新：

```bash
git fetch --tags && git checkout v<版本>
pnpm install --frozen-lockfile
rm -f dist/build-info.json     # 自动更新留下的版本信息，不删的话版本号会显示成旧的
pnpm build
node dist/main.js --check      # 只检查能不能启动
sudo systemctl restart qqops
```

要用后台网页的话，构建时再执行 `pnpm web:install && pnpm web:build`。

- 升级前先备份数据库。换回旧程序不会把数据改回去。
- 自动更新不会更新依赖。新版本改了依赖时要另外安装，见[部署包里有什么、怎么生效](./CD.md#3-部署包里有什么怎么生效)。
- 每个版本要注意什么，看[变更日志](../CHANGELOG.md)。
- 从很老的版本升级后，私信发一次 `/migrate`，看有没有要转换的旧数据。

## 备份与恢复（SQLite）

### 自动备份

机器人默认每 24 小时备份一次，保留最近 7 份，放在 `data/backups/`，文件名形如 `qq-group-ops-auto_20260101_030000.db`（ADR-0083）。

- 用热改项 `dbBackupIntervalHours` 改间隔，`dbBackupKeep` 改份数。
- 发 `/status proc`，看「定时备份」一行确认有没有在备份。
- **备份和数据库在同一块盘上**，磁盘损坏或服务器重装时会一起丢。重要数据要另外拷到别的机器。
- 用 `/data` 匿名化过的内容，在旧备份被清掉之前仍在备份里。
- 定时发言的图片不在备份里，换服务器时要把 `data/announcement-images/` 一起拷走。

执行 `/migrate` 之前也会自动备份一次，文件放在数据库旁边。

### 手工备份

不用停机器人：

```bash
mkdir -p backup
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('data/qq-group-ops.db',{readOnly:true});db.exec(\"VACUUM INTO 'backup/qqops-$(date +%Y%m%d_%H%M%S).db'\");db.close()"
```

这样得到的是一个完整的单文件。目标文件不能已经存在，所以文件名带时间。

> **注意**：不要在机器人运行时直接复制 `data/qq-group-ops.db`。最近的修改可能还在旁边的 `-wal` 文件里，只拷一个文件会丢数据。

### 恢复

> **注意**：必须先停掉机器人，否则会把数据库写坏。

```bash
sudo systemctl stop qqops
cp data/qq-group-ops.db data/qq-group-ops.db.before-restore          # 留一份现在的，以防万一
rm -f data/qq-group-ops.db-wal data/qq-group-ops.db-shm
cp backup/qqops-<时间>.db data/qq-group-ops.db
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('data/qq-group-ops.db');console.log(db.prepare('PRAGMA integrity_check').get());db.close()"
sudo systemctl start qqops
```

检查结果要是 `ok`。再看一两张表的条数，和备份时对得上。如果备份是由三个文件组成的（`.db`、`-wal`、`-shm`），要一起放回去。

**平时练一次恢复**：把一份备份复制到临时目录，对副本跑上面的检查命令，看完删掉。不用停机器人，也不碰线上数据。

## 备份与恢复（PostgreSQL）

机器人不备份 PostgreSQL，用官方工具。下面以 compose 里的 `db` 服务为例，用户名和库名按 `.env` 改。
数据库在别处时，去掉 `docker compose exec -T db`，加上 `-h` 和 `-p`。

```bash
# 备份，不用停机器人
mkdir -p backup
docker compose exec -T db pg_dump -U qqbot -d qq_group_ops -Fc > backup/qqops-$(date +%Y%m%d_%H%M%S).dump

# 恢复：先停机器人，中途出错会全部撤回
docker compose stop bot
docker compose exec -T db pg_restore -U qqbot -d qq_group_ops \
  --clean --if-exists --single-transaction --exit-on-error < backup/qqops-<时间>.dump
docker compose up -d bot
```

恢复后看一两张表的条数，和备份时对得上。

## 只跑一份进程

同一个程序目录**只能跑一份机器人**。两份同时跑会重复回复、重复发定时消息，还会同时改同一个数据库。

启动时程序会检查 `data/bot-instance.lock`，发现已经有一份在跑就拒绝启动，日志里是 `duplicate bot instance detected`。
检查现在有几份：

```bash
ps -ef | grep "dist/main.js" | grep -v grep     # 应该只有一行
```

有两份时，先弄清楚是谁启动的。只保留一种启动方式，例如 systemd，把另一份停掉。

## 应急：让机器人先停手

机器人乱发消息、误处罚或刷屏时，先让它停手再查。全局超管私信机器人：

| 想要的效果 | 发什么 | 怎么恢复 |
|---|---|---|
| 先别说话，程序继续跑（推荐） | `/stop 30m`，或 `2h`、`1d` | 到点自动恢复，或发 `/start` |
| 一直别说话 | `/stop forever` | 发 `/start` |
| 停掉进程 | `/stop` → 确认停止 | 被 systemd 或 Docker 拉起后保持静默，发 `/start`；没有守护程序就手动启动 |

- 静默状态存在 `data/stop-state.json`，重启和更新都不会丢。
- 要连进程一起彻底停住，用 `systemctl stop qqops`。
- 静默期间会怎样，见[停机与静默](./COMMANDS.md#停机与静默stopstart)。

## 启动自检、降级与回滚

### 某个功能加载失败

启动时各功能分开加载。某一个失败时，只有它不可用，用到它的指令会回「功能不可用」和原因，其他功能照常。
修好数据后，在 `/status proc` 或那张提示卡上点「重试加载」，不用重启。

启动时有功能加载失败或数据迁移失败，会私信订阅了「启动报告」的全局超管，默认已订阅。

### 重启和更新前的检查

`/restart` 和自动更新都会先检查新程序能不能启动，通过了才退出旧程序：

1. 旧程序先写完数据，再运行一次 `node dist/main.js --check`。它只做初始化，不连接 QQ，不发消息，也不改业务数据；
2. **通过**：拉起重启助手，旧程序退出，助手启动新程序；
3. **没通过**：旧程序**继续运行**，把坏的程序文件挪到 `data/dist-broken/`，换回上一次能启动的那份，并私信「重启已取消」。

- 自动更新对同一个有问题的版本只试一次。手动 `/restart` 不限次数，每次都会重新检查。
- 每次启动成功后，会在 `data/dist-backup/` 留一份当前程序，只保留一份。
- 回滚**不包括依赖**。新版本改了依赖时，要手工处理 `node_modules`。
- 检查结果在 `data/startup-check.json`；新程序启动后马上又退出时，原因在 `data/restart-failed.json`。

## 周期任务

所有周期任务共用一个定时器，默认每 60 秒检查一次，用热改项 `scanIntervalMs` 改，`0` 全部关闭。

| 任务 | 多久做一次 |
|---|---|
| 活动提醒、定时发言、投票截止、每日和每周小结、申诉转派、申请过期和超时提醒 | 每次检查 |
| 取消到期的黑名单和权限、删除到期的入群名单 | 每次检查 |
| 数据写不进数据库时私信「启动报告」的订阅者（ADR-0112） | 每次检查，最多 6 小时发一次 |
| 检查服务器上有没有传来新版本 | 每 60 秒，`deployCheckIntervalMs` |
| 从 GitHub Release 下载新版本 | 每 10 分钟，打开 `pullReleases` 才做 |
| 和 QQ 核对入群申请 | 每 10 分钟，`joinSyncIntervalMs` |
| 备份 SQLite | 每 24 小时，`dbBackupIntervalHours` |
| 清理过期数据 | 每 24 小时 |

任务一个接一个执行，某个出错不影响其他任务。上次执行时间在后台「运行状态」页看。

## 活动统计图片（可选）

统计图片需要绘图组件和中文字体，缺任何一个都会自动改成文字，活动本身不受影响。

```bash
pnpm add --lockfile-only @napi-rs/canvas
pnpm install --prod
```

装好后重启机器人。以后按新版本的 `package.json` 重装依赖时，这个组件会被去掉，要再装一次。

程序先找系统自带的中文字体，找不到才下载 Noto Sans SC（约 16 MB），存到 `data/fonts/`。

- 默认在 GitHub 直连和几个镜像里挑最快的，下完核对内容。要固定走某一条，改热改项 `downloadMirror`。
- 点「统计图片」后最多等 10 秒。字体没下完就先发文字统计，过一会儿再点。
- 下载失败时，文字统计的底部写着原因，再点一次会重试。
- 镜像清单从作者的网站取，6 小时内只取一次；取不到就用程序自带的。
- 想用别的字体，把 `activityStatsFontUrl` 改成它的地址。

## 手工救急：包化部署

自动发布会把两个文件传到服务器的 `incoming/`，或由机器人自己下载到那里，再由机器人校验、替换和重启，原理见[部署包里有什么、怎么生效](./CD.md#3-部署包里有什么怎么生效)。
这一节讲自动流程用不了时怎么手工处理。

相关的文件都在程序目录下：

| 位置 | 内容 |
|---|---|
| `incoming/deploy-<版本>.tgz` | 部署包 |
| `incoming/deploy-<版本>.json` | 投递标记，写着版本、sha256 和构建指纹。它出现才说明包传完了 |
| `incoming/*.cancelled-*` | 点了「取消」的包 |
| `incoming/*.failed-*` | 校验没通过的包 |
| `data/packages/` | 最近 3 个用过的包，回滚用 |
| `data/deploy-state.json` | 当前版本和上一个版本 |
| `data/deploy-receipt.json` | 最近一次更新的结果和失败原因 |
| `data/release-pull.json` | 自己下载时处理过的最近一个包，同一个包不会再下载 |

### 首次安装，或从 0.29.0 以前的版本升级

服务器上还没有能自己更新的程序时，第一次要手工解包。先从 Release 页下载 `deploy-<版本>.tgz`，放进 `incoming/`：

```bash
cd /path/to/qq-group-ops
mkdir -p /tmp/new-release
tar -xzf incoming/deploy-<版本>.tgz -C /tmp/new-release
rm -rf dist web/dist scripts && mkdir -p web
mv /tmp/new-release/dist /tmp/new-release/scripts .
mv /tmp/new-release/web/dist web/
node dist/main.js --check          # 通过后再用平时的方式启动
```

- 包里不含依赖和 `package.json`。首次安装时，从同一个版本的仓库里拷来 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`，执行 `pnpm install --prod`。
- 手工装的版本不在 `data/packages/` 里，所以下一次自动更新后没有可回滚的包。更新前先备份程序目录和数据库。

### 手工应用一个包

1. 把 `.tgz` 和 `.json` 两个文件放进 `incoming/`，**最后放 `.json`**；
2. 核对 sha256，两个值要一样：

   ```bash
   sha256sum incoming/deploy-<版本>.tgz
   grep -o '"sha256":[^,]*' incoming/deploy-<版本>.json
   ```

   从 Release 页下载的只有 `.tgz`。先把算出来的值和页面上这个文件的 SHA-256 对一遍，再自己写一个 `.json`：

   ```json
   { "version": "<版本>", "sha256": "<sha256>" }
   ```

3. 等一分钟左右，机器人会私信「发现新版本」。点「立即应用」马上更新，点「取消自动应用」放弃这个包；
4. 看结果：

   ```bash
   cat data/deploy-receipt.json
   ```

取消之后想再用，要重新发布一次，或者把两个文件改回原来的名字。

### 手工回滚

**先试按钮**：`/status proc` 卡片上的「回滚上一版本」，或后台「运行状态」页的「回滚到 vX」。它们会用 `data/packages/` 里的上一个包，走同样的校验。

机器人已经起不来、点不了按钮时，按[首次安装](#首次安装或从-0290-以前的版本升级)的步骤，把 `data/packages/` 里上一个版本的包手工解开。
两种办法都只换程序，不会把数据库改回去。

### 确认更新真的生效

版本号变了，不代表程序文件都换了。发 `/status proc`，看「构建自证」和「磁盘产物」是否一致，或者在服务器上比较：

```bash
curl -s http://127.0.0.1:8787/healthz | grep -o '"distFingerprint":"[^"]*"'    # 正在运行的
grep -o '"distFingerprint": *"[^"]*"' dist/build-info.json                      # 磁盘上的
```

两个指纹不一样，说明程序换了但还没重启，或者没换完整。先看 `data/deploy-receipt.json`，再重新发布一次。

## 配置搬家：`.env` → 系统配置

只有从 **0.29.0 以前**的版本升级才需要看。保留期、周期、自动更新、定时发言和后台会话这些设置，以前写在 `.env`，现在存在数据库里。

1. 备份正在用的 `.env`；
2. 升级并正常启动一次。程序会把 `.env` 里的旧值导入数据库，并私信全局超管一张「配置已从 .env 导入」：
   - 「已导入」：值已经存进数据库，效果和以前一样；
   - 「与内置默认值相同」：不需要存；
   - 「已忽略」：数据库里已经有改过的值，以数据库为准；
   - 「未导入」：值不合法，现在用的是默认值，要重新设置；
3. 确认没问题后，删掉 `.env` 里的这些行。有哪些项，见[系统配置](./CONFIGURATION.md#系统配置热改项config)。

- `TZ` 要留在 `.env` 里，它决定日志的时区。
- 导入只做一次，`--check` 不会触发导入。
- 改了 `.env` 却没有效果时，先发 `/config`，看这一项的「来源」。

## 排障速查

| 现象 | 先看 |
|---|---|
| 机器人不理人 | `/status proc` 有没有「停机 / 静默」；对方是不是普通成员，[成员只在私信里有回应](./COMMANDS.md#群里什么消息会被响应) |
| 群里不带 @ 的指令没反应 | QQ 群管理员有没有在机器人资料页开启「接收所有消息」 |
| 启动后马上退出 | 日志最后几行。常见原因：没填 QQ 凭据、已经有一份在跑、`ADMIN_API_SESSION_SECRET` 没填 |
| 数据好像没了 | 是不是从别的目录启动的；`DATABASE_URL`、`SQLITE_PATH` 有没有改过 |
| 改了 `.env` 没生效 | 有没有重启；这一项是不是热改项，热改项要用 `/config` 改 |
| 收不到通知 | `/notify` 有没有订阅；用 `/notify test` 试；QQ 里有没有关掉机器人的主动消息 |
| 撤回、禁言、移出群没成功 | 机器人是不是 QQ 群管理员；QQ 有没有给它开通这项能力。日志里有原因 |
| Webhook 收不到消息 | [回调校验不通过](#回调校验不通过) |
| 后台打不开或登不上 | [后台排障](#后台排障) |
| 发布了但没更新 | [自动发布的排障](./CD.md#6-排障速查) |
