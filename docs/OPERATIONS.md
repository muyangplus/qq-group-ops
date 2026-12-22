# 运维与部署（Operations）

> 怎么装、怎么跑、怎么升级、怎么备份，以及出问题时怎么查。
>
> - 配置项逐项说明见 [CONFIGURATION.md](./CONFIGURATION.md)，指令用法见 [COMMANDS.md](./COMMANDS.md)
> - 自动发布（GitHub Actions）怎么工作见 [CD.md](./CD.md)
> - 上线后怎么验收见 [ACCEPTANCE.md](./ACCEPTANCE.md)

## 目录

- [快速开始](#快速开始)
- [用 Docker Compose 部署](#用-docker-compose-部署)
- [事件通道：WebSocket 还是 Webhook](#事件通道websocket-还是-webhook)
- [管理后台](#管理后台)
- [备份与恢复（SQLite）](#备份与恢复sqlite)
- [备份与恢复（PostgreSQL）](#备份与恢复postgresql)
- [配置搬家：.env → 系统配置](#配置搬家env--系统配置)
- [活动统计图片（可选）](#活动统计图片可选)
- [只跑一份进程](#只跑一份进程)
- [应急：让机器人先闭嘴（/stop）](#应急让机器人先闭嘴stop)
- [启动自检、降级与回滚](#启动自检降级与回滚)
- [定时任务与自动重启](#定时任务与自动重启)
- [手工救急：包化部署](#手工救急包化部署)

## 快速开始

```bash
corepack enable
pnpm install
cp .env.example .env
# 然后按需填写 .env（默认使用 SQLite，无需配置数据库）
```

默认数据库是 SQLite 文件 `data/qq-group-ops.db`，启动时自动建表，不需要 Docker 或额外的数据库服务。

> **必须在仓库根目录启动**：`.env`、`data/`、`logs/` 都是相对当前工作目录解析的——从别处运行
> 会在那个目录另建一份 `.env`/`data`/`logs`，看起来像「数据丢了」。

如果默认 npm 源不可用，可使用镜像：

```bash
pnpm install --registry=https://registry.npmmirror.com
```

`pnpm dev`、`pnpm start` 会自动读取项目根目录的 `.env`。

`pnpm dev` 会默认使用 `debug` 日志级别，控制台按 `LOG_COLOR=auto` 自动判断是否彩色，并把日志写入 `logs/qq-group-ops.log`。

`pnpm dev`（或先 `pnpm build` 再 `pnpm start` / `node dist/main.js`）启动后：
**填好 QQ 凭据**（`QQ_BOT_APP_ID` / `QQ_BOT_CLIENT_SECRET`）才会连接官方 WebSocket 网关；
**缺凭据时进入 fake 模式**——只加载状态、不连网，打印一条 `fake mode: official WebSocket gateway not started` 后直接退出。
因此「启动是否正常」可以在**不含 `.env` 的临时目录**里冒烟验证（数据与日志会写在该临时目录，不会碰到项目数据）：

```bash
# 冒烟验证：不读仓库 .env、不连官方网关，退出码 0 即启动链路正常
mkdir -p /tmp/qqops-smoke && cd /tmp/qqops-smoke
ADMIN_USER_IDS=10001 node /path/to/qq-group-ops/dist/main.js
```

常用命令：

```bash
pnpm dev         # 本地开发入口（tsx 直接跑源码）
pnpm class:index # 可选：把 data/class.json 转成班级索引（入群审核规则用）
pnpm db:up       # 可选：用 Docker Compose 启动 PostgreSQL
pnpm test        # 运行 Vitest
pnpm typecheck   # TypeScript 类型检查
pnpm build       # 编译到 dist/（tsc -p tsconfig.json）
pnpm start       # 运行编译后的入口（需先 pnpm build）
```

> 只有**一个**机器人进程能连着同一个应用目录，见「[只跑一份进程](#只跑一份进程)」。

## 用 Docker Compose 部署

```bash
cp .env.example .env          # 填好凭据
docker compose up -d --build bot
docker compose logs -f bot
```

- 数据在挂载的 `./data` 里，删容器不丢；升级时重新 `up -d --build`；
- 想用 PostgreSQL：`docker compose --profile postgres up -d`，并把 `DATABASE_URL` 设为 `postgres://…`；
- 镜像**只含后端**：没有管理后台的网页文件，也没有生成班级索引的脚本。需要后台网页时，在本机构建后把 `web/dist` 挂进容器，
  或改由 nginx 托管（见「[管理后台](#管理后台)」的方式 B）；班级索引在本机生成后放进 `./data`；
- compose 默认**不映射端口**。要用 Webhook 或管理后台，需自己加 `ports`，并把对应的 `WEBHOOK_HOST` / `ADMIN_API_HOST` 设为 `0.0.0.0`，
  外面再由反向代理加上 TLS；
- 容器由 `restart: unless-stopped` 拉起，不要再叠加别的守护进程。

## 事件通道：WebSocket 还是 Webhook

默认走**官方 WebSocket 长连接**（出站连接，内网/家用宽带的机器都能跑，不需要公网入口）。
如果平台侧要求 HTTP 回调，或你的部署环境只提供公网 HTTPS 入站，则切到 **Webhook 模式**：

| | WebSocket（默认） | Webhook |
|---|---|---|
| 公网入口 | 不需要（出站连接） | **必须有**：公网 HTTPS 域名 + 证书（可挂反向代理） |
| 实例数 | 只能单实例 | 只能单实例 |
| 配置 | 零配置 | `EVENT_MODE=webhook` + `WEBHOOK_*` 五项 + 后台填回调地址 |
| 事件顺序 | 网关保证顺序 | 本项目**先回 ACK、再按接收顺序串行处理**（单实例内保序） |

切换步骤：

```bash
# .env
EVENT_MODE=webhook
WEBHOOK_PORT=3000          # 任选空闲端口（.env.example 里示例是 8786）；反向代理把 443 转发到这里
WEBHOOK_HOST=127.0.0.1     # 只让本机反代访问；确需直接暴露才写 0.0.0.0
WEBHOOK_PATH=/webhook/qq   # 必须与开放平台后台填写的一致
WEBHOOK_SECRET=            # 留空则复用 QQ_BOT_CLIENT_SECRET
```

1. 反向代理（Nginx / Caddy / frp 等）把 `https://<你的域名>/webhook/qq` 转发到 `127.0.0.1:<WEBHOOK_PORT>`，
   **不要**改写请求头与请求体（`X-Signature-Ed25519` / `X-Signature-Timestamp` 与原始 body 都要原样透传）；
2. 在开放平台后台把回调地址填成同一个 URL，保存时平台会发一次 `op=13` 校验请求 ——
   日志出现 `webhook url validation answered` 即校验通过；
3. 启动后日志应出现 `webhook gateway listening` 与 `event gateway started {mode:"webhook"}`；
4. **不要再开 WebSocket 通道**（`EVENT_MODE` 二选一），否则同一事件会被处理两次。

排查：

| 现象 | 先看 |
|---|---|
| 平台保存回调地址报「签名校验不通过」 | 见下节「校验不通过怎么试」：九成是密钥填错/密钥格式不符，不是算法 |
| 事件进来但机器人不回 | 日志有没有 `webhook request rejected: bad signature`（401）；有则核对密钥与反代是否改写请求体 |
| 重复处理 | 是不是多实例部署，或同时开了 WebSocket |
| 完全收不到 | 反代是否只暴露了路径前缀、HTTPS 证书是否有效、后台是否保存了回调地址 |

### 校验不通过怎么试（签名算法对齐）

事件回调和 URL 校验握手**用同一对 Ed25519 密钥**，密钥由机器人密钥（Bot Secret）派生。
本项目的实现与官方《安全和授权》逐字节一致：

```go
seed := botSecret                                    // 密钥原文字节
for len(seed) < ed25519.SeedSize { seed = strings.Repeat(seed, 2) }  // 翻倍到 ≥32 字节
rand := strings.NewReader(seed[:ed25519.SeedSize])    // 取前 32 字节
// 验签：msg = X-Signature-Timestamp + HTTP Body（header 原文 + 原始 body，不是 JSON）
```

`test/webhookSignature.test.ts` 里钉了官方 Demo 的公钥向量（secret 28 位 → seed 32 位 → 32 字节公钥逐字节比对），
算法被改错测试必红。

所以「签名校验不通过」基本不是算法问题，先按这个顺序查：

1. `WEBHOOK_SECRET` / `QQ_BOT_CLIENT_SECRET` 填的是不是 **Bot Secret**（别填成 AppID / Token）；
2. 反向代理有没有改写请求头或请求体 —— `X-Signature-*` 与**原始 body** 必须原样透传；
3. 后台填的回调地址与本服务 `WEBHOOK_PATH` 是否完全一致（含路径与结尾斜杠）。

三条都确认过仍不通过时，把「后台密钥字段的原文形态（多少位、是否含非十六进制字符）」与启动日志里的
`webhook url validation answered` / `webhook request rejected: bad signature` 一起发出来 ——
派生算法与握手签名内容都固定按官方实现（`WEBHOOK_KEY_DERIVATION` / `WEBHOOK_SIGN_CONTENT` 两个逃生舱已删除）。

## 管理后台

管理后台由两部分组成：机器人进程内的**管理 API**（默认关闭），和 `web/` 里的网页。用浏览器登录后可以审批、改规则、看审计、管活动等。
接口设计见 [ADMIN-API.md](./ADMIN-API.md)，功能清单见 [ADMIN-BACKEND.md](./ADMIN-BACKEND.md)。

### 打开管理 API

**默认关闭**；打开后它是**机器人进程内的第二个 Fastify 监听口**（默认 `127.0.0.1:8787`），
与 webhook 端口互不相干，所以「webhook 必须对外」与「管理面只在回环」可以同时成立。
设计与认证见 [ADMIN-API.md](./ADMIN-API.md)，配置项见 [CONFIGURATION.md](./CONFIGURATION.md) 的「管理 API」一节。

```bash
# .env
ADMIN_API_ENABLED=true
ADMIN_API_HOST=127.0.0.1      # 对外由反向代理终结 TLS；不要直接 0.0.0.0
ADMIN_API_PORT=8787
ADMIN_API_SESSION_SECRET=<32 字符以上的随机串>
ADMIN_API_PUBLIC_BASE_URL=https://ops.example.com
ADMIN_API_COOKIE_SECURE=true  # 挂了 TLS 反代才开
```

**不需要第二个进程单元** —— 端口随机器人一起起停。systemd / compose 都不用改，
只要 `.env` 里有上面几项、并且机器人连了数据库（`DATABASE_URL=memory` 时没有令牌表，
监听口会被跳过并记一条 `管理 API 已开启但没有数据库，跳过监听口`）：

```bash
pnpm build && pnpm start            # 机器人起，管理 API 的监听口跟着起
curl -s http://127.0.0.1:8787/healthz   # 健康检查：{"ok":true,"version":…}
```

- 端口被占用只记 `管理 API 监听失败（机器人继续运行）` 并继续跑机器人 —— 管理面是旁路能力，
  不该拖垮收消息；改 `ADMIN_API_PORT` 或先停掉旧进程；
- `node dist/main.js --check`（启动自检）**不占端口**：自检只做初始化。

`pnpm admin:api`（`dist/adminApi/main.js`）是**只读巡检入口**：独立进程、只读仓储，
适合「不想重启机器人、只想看状态 / 审计」的场景；它不装配写端点（审批 / 规则 / 活动 / 导出
一律回 503），写操作一律走机器人进程内那个监听口。

### 重启、以及两个入口并存

管理 API 有**两个入口**，都用 `ADMIN_API_HOST:ADMIN_API_PORT`（默认 `127.0.0.1:8787`）：

| | 机器人进程内的监听口 | `pnpm admin:api` 只读巡检 |
|---|---|---|
| 谁能起 | 机器人（`ADMIN_API_ENABLED=true`） | 手工执行 |
| 读端点 | ✅ | ✅（直读仓储） |
| 写端点 | ✅ | ❌ 一律 503 |
| 会话 | 内存（**重启即全部失效**） | 内存（与机器人互不影响） |
| `/restart` 时 | **跟着机器人一起关掉再重建**，期间短暂不可用（几秒，前端表现为请求失败而不是 401） | 不受影响（除非你自己停它） |

- **同一个端口只能有一个入口**：两个都起时，后起的那个必然 `EADDRINUSE`。
  - 巡检先起 → 机器人侧只记一条 `管理 API 监听失败（机器人继续运行）` 并继续收消息。
    此时端口上服务的是**只读**的巡检进程：**写端点会 503**（日志里会写明这一点）；
  - 机器人先起 → 巡检进程打印同样的提示后退出（退出码 1）。
  - 想长期共存就换端口（例如只读巡检用 `ADMIN_API_PORT=8788`）。
- 自检（`node dist/main.js --check`，`/restart` 前后各跑一次）**不占管理端口**：
  自检在起监听口之前就返回了，所以不会和旧 / 新进程抢 8787。

### 网页怎么交付

发版时会构建网页并随产物一起上传（`web/dist`），服务器上**不需要**装前端依赖，也不用手工构建。

**方式 A（默认，推荐）：机器人自己托管。**

管理 API 默认就会托管 `web/dist`（`ADMIN_API_WEB_DIR`，默认值就是它）：`/`、`/login`、
`/pending` 等页面由它提供，带扩展名的请求按文件给、导航请求回退 `index.html`（SPA）。

- 反向代理只需要 `location / { proxy_pass http://127.0.0.1:8787; }`；
- 「整个域名反代到 8787」于是完全够用，**不用**在 nginx 里配 `root`；
- 目录不存在（没构建 / 没部署前端）时自动跳过：接口照常，页面回 404 并提示；
- 想关掉（改回 nginx 托管）就设 `ADMIN_API_WEB_DIR=`（空值）。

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
  }
}
```

**方式 B：nginx 托管网页，只把接口转给机器人。**

不想让机器人发静态文件时，把 `ADMIN_API_WEB_DIR` 设成空值，改由 nginx 托管：

```nginx
server {
  listen 443 ssl;
  server_name ops.example.com;
  # ssl_certificate / ssl_certificate_key ...

  # SPA：找不到的路径一律回 index.html（前端路由自己处理）
  root /opt/qq-group-ops/web/dist;
  location / {
    try_files $uri $uri/ /index.html;
  }

  # 管理 API（机器人进程内的回环监听口）：同源反代，绕开 CORS 与 SameSite 限制
  location ~ ^/(api|auth|healthz) {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

同源是关键 —— 会话 cookie 是 `SameSite=Strict` 的，跨源会把登录态吃掉（两种方式都同源）。

- `.env` 里 `ADMIN_API_PUBLIC_BASE_URL=https://ops.example.com`（拼登录链接）、
  `ADMIN_API_COOKIE_SECURE=true`（挂了 TLS 才开）；
- **本地开发**不需要 nginx：`pnpm web:dev` 会把上面前缀代理到 `ADMIN_API_PROXY`；
- **只想在本机看一眼构建产物**：`pnpm web:build && pnpm --dir web run preview`（默认 4173，不代理 API）；
- **想手工补一次前端**（例如不想等下次发版）：在本地 `pnpm web:install && pnpm web:build`，
  把 `web/dist` 传到应用目录的同名位置即可（CD 走的是同一套命令、同一份产物）。

### 管理后台排障

| 现象 | 原因 / 处理 |
|---|---|
| `/healthz` 连不上 | `ADMIN_API_ENABLED` 没开、端口被占用、或纯内存模式（看启动日志 `admin api listening (in-process)` / `管理 API 监听失败`） |
| 登录 401 `invalid_token` | 令牌已用过 / 超过 10 分钟 TTL / 复制时漏字符 —— 重新 `/admin login` 或 `pnpm admin:token --user=<openid>` |
| 登录 403 `csrf` | 页面之外的调用忘了带 `X-Admin-Request: 1` |
| 写端点 503 `unavailable` | 连到了只读巡检模式（`pnpm admin:api`）的端口；改用机器人进程内的监听口 |
| 写端点 403 `forbidden` | 该操作要的权限不够（审批 / 规则 / 活动要**本群群管理员 130**，全局规则要**平台超管 240**；`/api/audit` 里也有一条 `admin_api:denied`） |
| 只读端点 403 `forbidden` | 只读也有门槛（平台级信息要 240，群级要本群 120）；`/api/pending`、`/api/activities` 对够不着的群是**少返回**而不是 403 |
| 审计 400 `bad_request` | `GET /api/audit` 非平台超管必须带 `?group=<群 ID>` |
| 写端点 409 `conflict` | 这条入群申请已经被别人处理过（群管理后台 / 另一位管理员） |
| 429 `rate_limited` | 兑换端点每分钟 10 次、会话每分钟上限由热改项 `adminApiRateLimitPerMinute` 控制（默认 60） |
| 接口 503 | 连着内存模式（没有数据库），或该数据源未装配 |
| 想立刻踢掉所有人 | 重启机器人（会话只在内存里）或换 `ADMIN_API_SESSION_SECRET` |

## 备份与恢复（SQLite）

默认库是 `data/qq-group-ops.db`（WAL 模式）。**备份一律首选 `VACUUM INTO`**（ADR-0071）：
它把库内容写成一个**新的单文件**，是一致快照（含还在 WAL 里、尚未 checkpoint 的提交）——
热库也能直接做，**不用停服务**，也不用带上 `-wal` / `-shm`。

**自动备份**：`/migrate` 执行前会自动做一次（同目录、命名 `{原名}_YYYYMMDD_HHMMSS{扩展名}`）。
日志与结果卡里会写明这次是 `VACUUM INTO 一致快照`，还是兜底的 `文件拷贝（不是原子快照）`。

**手工备份**（想自己来一份时；同样不必停服务）：

```bash
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('data/qq-group-ops.db',{readOnly:true});db.exec(\"VACUUM INTO 'backup/qqops-$(date +%Y%m%d_%H%M%S).db'\");db.close()"
```

- 目标文件**必须不存在**（`VACUUM INTO` 的硬要求），所以文件名带时间戳；
- 源库以**只读**打开 —— 备份过程不改动线上库；
- 老 SQLite（< 3.27）或那份文件**根本不是 SQLite** 时，程序会退回「拷 `.db` + `-wal` + `-shm`」，
  并在 `mode` / `detail` 里**如实标注不是原子快照**（绝不假装干净）。
  ⚠️ 那种情况下 `.db` / `-wal` / `-shm` **是一套**：只拷 `.db` 会丢掉 WAL 里尚未 checkpoint 的提交；
- PostgreSQL 不做文件备份：迁移前自行 `pg_dump`（结果卡里也会提醒）。

**恢复**（**必须先停服务**，否则在线改文件会把库写坏）：

```bash
systemctl stop qqops
# ① VACUUM INTO 的快照：一个文件就够（原来的 -wal / -shm 一并清掉）
rm -f data/qq-group-ops.db-wal data/qq-group-ops.db-shm
cp backup/qqops-<时间戳>.db data/qq-group-ops.db
# ② 若是「文件拷贝」那种备份：三个一起放回去（备份里没有 -wal 就删掉目标文件）
# cp backup/<时间戳>/qq-group-ops.db-wal data/qq-group-ops.db-wal
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('data/qq-group-ops.db');console.log(db.prepare('PRAGMA integrity_check').get());db.close()"
systemctl start qqops
```

- `integrity_check` 要回 `ok`；再抽查关键表（`SELECT COUNT(*) FROM join_requests` 之类）与备份时刻对得上；
- 这套「备份 → 破坏 → 恢复 → 校验」的流程有**本机演练用例**照着跑：
  `node node_modules/vitest/vitest.mjs run --configLoader runner test/dbBackup.test.ts`
  （覆盖：真库的 `VACUUM INTO` 单文件快照、热库 + WAL 未落盘提交的恢复、兜底拷贝路径、非 SQLite 文件）。
  真机演练（D8-b）就是把同一条流程在被托管的库上再走一遍 —— **备份这一步现在不必先停服务**。

## 备份与恢复（PostgreSQL）

机器人不替 PostgreSQL 做备份，用官方工具。下面以 compose 的 `db` 服务为例
（库名 / 用户按 `.env` 的 `POSTGRES_DB` / `POSTGRES_USER` 改）；外部 PG 去掉 `docker compose exec -T db`，换成 `-h` / `-p`。

```bash
# 备份：一致快照，不用停服务；-Fc 是压缩格式，只能用 pg_restore 恢复
docker compose exec -T db pg_dump -U qqbot -d qq_group_ops -Fc > backup/qqops-$(date +%Y%m%d_%H%M%S).dump

# 恢复：先停机器人；整个恢复是一个事务，中途出错会全部回滚
docker compose stop bot
docker compose exec -T db pg_restore -U qqbot -d qq_group_ops \
  --clean --if-exists --single-transaction --exit-on-error < backup/qqops-<时间戳>.dump
docker compose up -d bot
```

恢复后抽查关键表的条数（`SELECT COUNT(*) FROM join_requests` 之类）与备份时刻对得上。

## 配置搬家：`.env` → 系统配置

0.29.0 起，热改项（保留期 / 各种周期 / 部署监测 / 定时发言 / 管理后台会话·令牌·限流）**不再从
`.env` 读**：默认值在代码里、生效值存在库里的 `platform_settings` 表。升级**不需要你做任何事**
（启动时会自动导入，见第 2 步），但想让 `.env` 变干净就按这个顺序来：

1. **先备份你实际在用的那份 `.env`**（下面以放在 `data/.env` 为例；导入只写库、不碰 `.env`，但删行前留一份总没错）：

   ```bash
   cp data/.env data/.env.bak-$(date +%Y%m%d_%H%M%S)
   ```

2. **升级并正常启动一次**（不是 `--check`），然后看超管私信里的「**配置已从 .env 导入**」卡，
   或 `logs/` 里的 `platform settings imported from env` 一行：

   - 「**已导入 X 项**」= 这些键的值已经写进库，**行为与升级前完全一致**；
   - 「**N 项与内置默认值相同**」= 没写库（值本来就一样，写进去只会多一行无意义的覆盖记录）；
   - 「**已忽略 X 项**」= 库里本来就有覆盖值（比如你在后台改过），`.env` 里那一项**不再有任何影响**；
   - 「⚠️ **N 项没导入**」= 值不合法（老版本会直接拒绝启动，现在降级成「按默认值跑」+ 提醒**一次**）：
     要么改成合法值（下次启动会再导入一次），要么删掉那一行。

3. **确认无误后删掉 `.env` 里那些行**（`.env.example` 末尾注释里列了全部热改项名字），再重启一次 ——
   行为**不应有任何变化**（一切以库为准）。想回到内置默认值：私信 `/config clear <项>`。

4. **以后怎么改**：私信 `/config set <项> <值>`（全局超管、只在私信），或管理后台「配置」页；
   改完**立即生效、不用重启**；面板的「来源」列会写清是「内置默认」「`.env` 默认」还是「已覆盖」。

> **`TZ` 是唯一例外**：展示时区仍然从 `.env` 读启动默认值（日志时间在连库之前就要用），
> 同时也能被 `/config set displayTimezone` 覆盖 —— 这一项**别从 `.env` 里删**。

### 想回退

`.env.bak-*` 就是回退材料：把行贴回去 + `/config clear` 掉这些项（等于删掉库里的覆盖行），
重启后老行为回来。**注意**：只要库里还有覆盖行，`.env` 里的同名键就永远不生效 ——
排查「我改了 `.env` 怎么没用」时，先看 `/config` 面板的「来源」列。

### 自检不写库

`node dist/main.js --check`（部署自检）是**只读演练**（ADR-0069）：它**不执行导入**（ADR-0066），
**也不补超管默认通知订阅行**（那笔写库排在自检早退之后）。它会读库、跑迁移检查、加载班级库，
只写自己的 `data/startup-check.json` 与日志。

所以「自检通过」不代表这次升级已经完成了那两笔启动副作用 —— 它们都发生在**正常启动**的那份进程里。
要确认自检真的没写：自检前后对比 `platform_settings` 的行数
与 `notification_subscriptions` 的条数。

## 活动统计图片（可选）

统计图片需要绘图依赖和中文字体，缺任何一个都会自动改成文字统计卡，活动本身不受影响。

```bash
pnpm add @napi-rs/canvas                                    # 绘图依赖；装不上不影响启动
```

- 字体**优先用系统自带的**（Windows 雅黑、Linux `NotoSansCJK*` / `wqy-*`、macOS 苹方），找不到才从热改项
  `activityStatsFontUrl`（默认 Noto Sans SC 官方地址）下载，缓存到 `data/fonts/`；
- 换成自己的字体地址：私信 `/config set activityStatsFontUrl <地址>`；值留空表示只用系统字体。

## 只跑一份进程

同一个应用目录**只能有一份** `node dist/main.js`。两份同时在跑的后果不是「多发一条通知」这么轻：
各自连网关、各跑一套周期任务（定时发言会重复发言）、同时写同一个 SQLite，
而且每次部署会各发一张「发现新版本」、各重启一次（自我维持成两份）。

```bash
# 只应该有**一行**输出
ps -ef | grep "dist/main.js" | grep -v grep
```

- 从 0.27.1 起，启动时会抢 `data/bot-instance.lock`：锁里的 pid 还活着且不是自己 →
  **拒绝启动**（日志记 `duplicate bot instance detected: refusing to start`，
  并留证 `data/duplicate-instance.json`，退出码 1）。持有者已经退出则自动接管。
- **只留一个「拉起者」**：用 pm2 / systemd / docker `restart:always` 时不要再依赖自我重启
  （`/restart` 仍能重载新版本，但守护进程也会拉起一份 —— 那一份会被单实例闸拒绝）。
- 发现有两份时的处理：确认部署已完成（FTP 传完），然后

```bash
cd /path/to/qq-group-ops
pkill -f "dist/main.js"          # 两份都停
sleep 2
ps -ef | grep "dist/main.js" | grep -v grep     # 应无输出
# 用你平时的启动方式拉起**一份**（例如 nohup node dist/main.js >> logs/stdout.log 2>&1 &）
ps -ef | grep "dist/main.js" | grep -v grep     # 应只有一行
```

## 应急：让机器人先闭嘴（`/stop`）

机器人正在**乱发消息 / 误处罚 / 刷屏**时，先让它停手，再慢慢查：

| 你想要的效果 | 私信发什么 | 恢复方式 |
|---|---|---|
| 先别说话，但进程还在（推荐） | `/stop 30m`（或 `2h` / `1d`） | **到点自动恢复**，或 `/start` 提前恢复 |
| 一直别说话，直到我处理完 | `/stop forever` | `/start`（或卡片上的「立即恢复」） |
| 彻底停掉进程 | `/stop` → 点「确认停止」（弹二次确认） | **不会自启**：手动启动，或你自己的守护进程拉起 |

- 三条指令都**只在私信**里用（群里发会把结果私信给你、群里静默）；仅**全局超管**；都写审计
  （`platform_silence` / `platform_stop` / `platform_resume`）。
- 静默期间：非超管的**消息完全不处理**（不回复、不审核、不处罚、不推送）；群里一条都不发、
  私信只回超管（超管的 `/status proc`、`/start` 照常可用）。周期任务里只有**会发消息**的几项停跑，
  保留期清理与部署监测照跑。
- 状态落 `data/stop-state.json`（**重启 / 部署重启都不丢**）；静默中启动时日志会写一条
  `starting in silence mode: only super admins will be served`。
- 「机器人怎么不理人」的第一件事：`/status proc` 看有没有「**停机 / 静默**：静默中（到 …）」这一行。
- 停机那档之后进程就停在那儿了 —— **没有任何自动拉起**（自我重启助手只服务 `/restart` 与部署）。
  长期可用就用 systemd `Restart=always` / pm2 / docker `restart: unless-stopped` 这类守护。

## 启动自检、降级与回滚

**模块降级**：启动时按**功能域**逐个加载，某个模块（群规则 / 活动 / 通知中心 / 处罚与申诉 …）加载失败
**不会让机器人起不来** —— 它被标成降级，该功能域的指令、按钮、事件与周期任务一律拒绝执行并回
「功能不可用 + 原因」，其它功能照常。诊断与恢复入口（`/help`、`/menu`、`/status`、`/restart`、`/migrate`）
不受影响；超管可在 `/status proc` 或拒绝卡上点「重试加载」，修好数据不用重启。

**启动报告**：启动时有模块降级或数据迁移失败，会私信订阅了「启动报告」话题的超管（默认开、可退订）。

**重启 / 自动部署前的自检（`--check`）与回滚**：自检在**旧进程退出之前**跑 —— 跑不过就**不退出**，
最坏只是「这次重启没生效」，不会变成「旧进程没了、新进程又起不来」。

```text
把新版本交给服务器 → /restart 或部署监测触发重启
  1. 旧进程先 flush 写队列，然后自己跑 `node dist/main.js --check`
     （只做初始化：读配置 / 连库 / 建表 / 加载各模块；不接网关、不起定时器、不发重启回执）
     → 结果写 data/startup-check.json
  2. 自检通过 → 拉起自我重启助手 → 优雅退出 → 助手拉起新进程
  3. 自检不过 → **不退出**：
     · 坏构建挪进 data/dist-broken/，从 data/dist-backup/ 换回上一次能起来的构建
     · 记下这个版本，部署监测不再重试同一版本（版本一变重新给机会）
     · 私信一张「重启已取消」卡（手动→发起人；自动→全部全局超管），带两个按钮：
       「再次检查」只跑自检不重启；「强制重启」跳过自检直接换版本
  4. 手动再发 `/restart` 会**再检查一次**（不是跳过）；换版本后自检通过则自动清掉失败记录
```

- 快照在**每次初始化成功后**刷新（`data/dist-backup/`：`dist/` + `package.json` + `pnpm-lock.yaml` + manifest），只保留一份；
- 自检的判据是**硬失败**（配置 / 数据库 / 建表 / 装配期抛错）；模块降级与迁移问题只写进结果文件 ——
  它们已经由模块隔离兜住，不该拦住升级；
- 助手侧还会**再跑一次**同样的自检后才拉起（兜「自检通过之后环境又变了」）；新进程起来 3 秒内又挂掉时，
  助手写 `data/restart-failed.json` 留证据；
- **边界**：`node_modules` 不参与回滚（依赖大改时仍需人工处理）；第一次部署还没有快照时，
  自检不过是「不退出 + 私信」，没有版本可回。回滚过的机器人启动时会私信超管：当前版本 + 回滚原因。

## 定时任务与自动重启

**统一计时**：全项目只跑一个定时器，周期由热改项 `scanIntervalMs` 决定（默认 60 秒；`0` = 关闭所有周期任务）。
保留清理（24 小时）、活动提醒、申诉超时轮转、待审批申请 TTL（**每轮**检查，过期申请立刻从 `/pending` 消失）、
部署监测都注册到这个节拍上；活动提醒与申诉轮转每轮都检查（精度即扫描周期），保留清理按 24 小时节拍。
一轮内**串行**执行，单个任务抛错不影响其它任务；上一轮没跑完时这一轮跳过（不叠加）。

**部署监测（默认开；热改项 `autoRestartOnDeploy` 关）**：下面说的是逐文件上传（`mode=files`）时怎么判断「新版本已传完」；
默认的产物包部署见「[手工救急：包化部署](#手工救急包化部署)」。两条一起用：**CD 侧把 `package.json`（版本标记）拆成最后单独一段上传**（ADR-0057），
所以「服务器上的版本号变了」严格等于「代码已经全部就位」；服务器侧再加一道
**构建指纹**判据（`distFingerprint()`，只哈希相对路径 + 文件内容，不看 mtime）——
版本号变了但指纹与启动时一致 → 说明这份进程已经跑着最新代码（它是在「代码已落地、
`package.json` 还没落地」的窗口里启动的），**不再排重启**（真机报过「一次部署跳两次」）。

```text
1. 版本号变了（且 dist/ 指纹也变了）→ 私信全部全局超管：当前版本 → 新版本，计划 N 分钟后自动重启
2. 卡片两个按钮：「取消自动重启」（同一版本不再提醒） / 「立即重启」
3. 到点没人取消 → 走 /restart 的同一套自我重启流程（受理后同一目标版本不再排第二轮）
4. 重启完成 → 给全部全局超管发回执（v0.20.0 → v0.21.0、本次启动时间、耗时）
```

- 宽限期默认 10 分钟（`deployRestartDelayMinutes` 设为 `0` = 检测到就重启，仍先发通知卡）；
- **前提**：机器人的工作目录 = FTP 上传目标目录，否则读不到新版本；
- 指纹读不到（源码直跑、`dist/` 缺失）时**退回纯版本号判据**：宁可多提醒一次，也不能漏掉真部署；
- **受理过重启的目标版本不再排第二轮**：受理 ≠ 旧进程已经退出（还有自检 + 拉起助手 + 等新进程
  起来的几秒），不记住就会把同一次部署看两遍（真机报过「一次部署通知两次、改版两次」，间隔 5s）；
  手动 `/restart` 排好助手后也回写这份记忆，免得与自动重启撞成两次；
- 没被受理（`requestRestart` 返回 false，例如重启钩子没装配）时保留待重启状态、
  延后 5 分钟重试，并私信超管说明；**受理之后**助手再出问题（起不来 / 起来就报错）→
  拦掉同一版本的自动重试、私信超管，旧进程不退出（`data/restart-failed.json`）。

## 手工救急：包化部署

CD 默认不逐文件同步，而是**两个文件、两段上传**：

| 文件 | 谁写 | 作用 |
|---|---|---|
| `incoming/deploy-<版本>.tgz` | CD 第一段 | 产物包：`dist/` + `web/dist/` + `scripts/` + `pnpm-lock.yaml` + `.env.example`，内含 `dist/build-info.json` |
| `incoming/deploy-<版本>.json` | CD 第二段（**最后落地**） | 投递标记：版本 / commit / **sha256** / **dist 指纹** / 构建时间。「它到了 = 传完了」 |

机器人每个扫描周期扫一次 `incoming/`，看到标记才动手：
**sha256 校验**（防半传）→ 解到 `data/incoming/<版本>/` → 用 `distFingerprint()` 与包内
`build-info.json` **自证** → **先私信超管一张「发现新版本」卡**（含计划时刻 +「取消自动应用 /
立即应用并重启」两个按钮）→ 等宽限期（`deployRestartDelayMinutes`，默认 **10 分钟**）→
**整目录替换** `dist/` `web/dist/` `scripts/`（`data/`、`.env`、`logs/` **绝不碰**）→
走既有「自检 → respawn」重启。
成功写 `data/deploy-state.json` 与 `data/deploy-receipt.json`，把包归档到 `data/packages/`
（**只留最近 3 个**），并作废 FTP 同步状态。失败则坏包改名 `*.failed-<ts>` 留证 + 私信超管，
**运行中的机器人不受影响**。
「取消」= **放弃这份投递**：产物一个字节都不动，`incoming/` 里那两个文件改名
`*.cancelled-<ts>` 留证（所以它不会自己生效，也不会在下次重启进程后又冒出来）—— 想上线就重新发布一次；
也可以点「立即应用并重启」跳过宽限期。

### 首跳：服务器上还是「没有安装器」的老版本怎么办

包模式的产物**只有带 `DeployInstaller` 的新代码才解得开**，而新代码又得先上服务器 ——
所以「第一个带包化的版本」（0.29.0）要走**老路径**交付，之后再走包模式。三条路，任选一条：

**A. 用 CD 的 `mode=files`（推荐，最短）**

1. 先在服务器上备份配置（这一步永远值得做）：`cp data/.env data/.env.bak-$(date +%Y%m%d_%H%M%S)`；
2. Actions → `CD · FTP 发布` → Run workflow：
   - `ref` 填**要上的 tag**（例 `v0.29.0`，留空 = 当前分支）；
   - `mode` 选 **`files`**（逐文件上传 + `package.json` 版本标记最后落地，ADR-0057 的老路径）；
3. 老进程按「版本 + 指纹」判据发现新版本 → 自检 → respawn → 新代码起来（这一步就是 0.27.x 能做的）；
4. **注意**：如果这次发布同时建过 Release，那次包模式 CD 已经把 `incoming/deploy-<版本>.{tgz,json}`
   留在服务器上了 —— 新进程起来后 `DeployInstaller` 会**先把这份包用上**（多一次重启，
   同时把包归档进 `data/packages/`、让「回滚上一版」按钮可用）。
   现在是「先提醒 + 宽限期」：会先私信一张「发现新版本」卡，默认 **10 分钟**后才应用 ——
   不想等就点卡上的「立即应用并重启」。
   不想多这一次重启就先删掉再放行：`rm -f incoming/deploy-<版本>.tgz incoming/deploy-<版本>.json`。
5. **它还有第二个用途**：`mode=files` 按仓库现状同步「产物白名单 + 根 `package.json`」——
   服务器上的根文件**被误删 / 落后**时也用它补（2026-10-04 的 `state-name` 事故就是
   包模式 CD 把 `package.json` 删了，靠再跑一次修好的 `mode=files` 补回）。
   日志里 `Deleting: 0 B` = 这次没删服务器上的任何东西，可以放心跑。

**B. 手工解包（CD 完全不可用时）**

```bash
cd /path/to/qq-group-ops
cp data/.env data/.env.bak-$(date +%Y%m%d_%H%M%S)
tar -xzf incoming/deploy-<版本>.tgz -C /tmp/new-<版本>          # 包里是 dist/ web/dist/ scripts/ …
rm -rf dist web/dist scripts && mv /tmp/new-<版本>/{dist,web,scripts} .   # 其余文件（.env/data/logs）不动
node dist/main.js --check                                       # 自检通过再重启
nohup node dist/main.js >> logs/stdout.log 2>&1 &               # 用你平时的启动方式
```

**C. 先不动服务器**：什么都不做 —— 老版本继续跑，等你方便时再按 A / B 来。
（包模式的那两个文件会一直留在 `incoming/` 里，不会自己生效。）

> 之后的版本回到默认的包模式（`Release published` 自动跑）就行：新代码会扫 `incoming/`、
> 校验 sha256、自证指纹、整目录替换 —— 这也是「混装 `dist`」这类事故**根治**的地方。

### 怎么手动应用一个包（CD 挂了 / 只想手工上一次）

```bash
cd /path/to/qq-group-ops

# ① 把两个文件放好（版本号换成你要上的那个；`incoming/` 与 dist/ 同级）
ls -l incoming/deploy-<版本>.tgz incoming/deploy-<版本>.json   # 都应该有

# ② 先自己校验一遍 sha256（与标记里的 sha256 对上才继续）
sha256sum incoming/deploy-<版本>.tgz
grep -o '"sha256":[^,]*' incoming/deploy-<版本>.json

# ③ 剩下的交给机器人：下个扫描周期（scanIntervalMs，默认 1 分钟）它会校验并私信超管
#    「发现新版本 · 计划 N 分钟后自动应用并重启」；想马上上线就点卡上的「立即应用并重启」，
#    想先不上就点「取消自动应用」（这份投递会被放弃，两个文件改名 *.cancelled-<ts> 留证）。
#    想立刻看结果：
tail -f logs/qq-group-ops.log | grep -i deploy
cat data/deploy-receipt.json          # 最近一次部署结果（成功/失败与原话原因）
cat data/deploy-state.json            # 当前生效 / 上一个版本
```

### 怎么手动回滚

**首选**：机器人 `/status proc` 卡片上的「回滚上一版」按钮，或管理后台「运行状态」页的同名按钮
（都是「重新应用 `data/packages/` 里的上一个包」，同一套校验）。手工等价操作：

```bash
cd /path/to/qq-group-ops
cat data/deploy-state.json            # 看 previousVersion / previousSha
ls -l data/packages/                  # 上一个包还在不在（只保留最近 3 个）
# 把归档里的包当成新投递重新放一份（sha256 用归档包的实算值）
cp data/packages/deploy-<上一个版本>.tgz incoming/
sha256sum incoming/deploy-<上一个版本>.tgz
# 按上面的「手动应用」写一份 deploy-<上一个版本>.json 放进去（sha256 用刚算的值，
# distFingerprint 用 `node -p "require('./data/incoming/<上一个版本>/dist/build-info.json').distFingerprint"`）
# 没有现成的 build-info 就从归档里解出来看一眼：
tar -xzf data/packages/deploy-<上一个版本>.tgz -C /tmp/peek dist/build-info.json && cat /tmp/peek/dist/build-info.json
```

> 回滚**不是**「把文件换回去就完事」：它同样要过 sha / 指纹自证，所以拿不准就点按钮 ——
> 手工拼标记写错一个字段只会被拒绝（并私信说明原因），不会装上半个版本。

### 怎么清理 FTP 同步状态（上传被跳过时）

`ftp-sync-state-*.json` 是 FTP Action 记「上次传过什么」的状态文件 —— **正常包化流程已经不需要它**
（每轮只传 2 个文件 = 每次全量）。**四个文件各归一个上传步骤**，共用就会互相删对方的文件
（2026-10-02 与 2026-10-04 两次真机事故都是这么来的）：

| 状态文件 | 归哪个上传步骤 |
|---|---|
| `ftp-sync-state-package.json` | 包模式第一段（`incoming/deploy-<版本>.tgz`） |
| `ftp-sync-state-marker.json` | 包模式第二段（`incoming/deploy-<版本>.json` 投递标记） |
| `ftp-sync-state-code.json` | `mode=files` 第一段（产物：`dist/` `web/dist/` `scripts/` …） |
| `ftp-sync-state-files-marker.json` | `mode=files` 第二段（根 `package.json` 版本标记） |

机器人自己动过 `dist/`（自解包 / 回滚）之后会**主动删掉**它们，让下一轮 CD 全量。
手工清（例如怀疑上传被跳过、版本号升了代码没升）：

```bash
cd /path/to/qq-group-ops
ls -l ftp-sync-state-*.json 2>/dev/null      # 有就说明还在
rm -f ftp-sync-state-*.json                  # 四个一起清
# 下一轮 CD 会因此全量上传（一次性，不是每次都全量）
```

### 三连 `grep -c`：确认 dist 真的是新的

「版本号变了」不代表「代码真的上来了」（0.27.3 真机事故：`package.json` 是新版、
`dist/adminApi/backend.js` 却是旧的）。**部署后**在服务器上跑这三条，三条都必须 ≥ 1：

```bash
cd /path/to/qq-group-ops
grep -c boundGroupIds dist/adminApi/backend/permissions.js   # 后台群列表用绑定表当权威来源
grep -c 定时发言总开关 dist/modules/settings/settingDefinitions.js   # 定时发言总开关
grep -c isStartupCheck dist/main.js                     # 自检进程不参与单实例锁
```

- 任何一条是 `0` → 这次上传/替换**没真的生效**；先看 `data/deploy-receipt.json` 与日志，
  再按上面的「清理 FTP 同步状态」处理，然后重新发布。
- 当前代码构建出来是 `2 / 1 / 5`；数字随代码变，只要三条都 ≥ 1 就算通过。
- 另外看一眼 `dist/build-info.json` 与 `/healthz` 的 `distFingerprint` 是否一致 ——
  不一致说明「进程跑的产物」与「磁盘上的产物」不是同一份（等重启或重新部署）。

### 现场自证：跑的是哪份产物

```bash
curl -s http://127.0.0.1:8787/healthz | tee /dev/stderr | head -c 400
# { "ok": true, "version": "...", "distFingerprint": "...", "buildInfoCommit": "...",
#   "appliedVersion": "...", "rollbackVersion": "..." }
```

或者机器人里 `/status proc`（仅平台超管）：「构建自证」行给指纹 / commit / 构建时间，
「磁盘产物」行告诉你指纹是否与运行中的一致。
