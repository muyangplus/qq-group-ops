# 自动发布（CD）

在 GitHub 发布 Release 后，工作流会构建产物并通过 FTP 传到服务器，机器人自己完成替换和重启。
服务器的首次安装与日常运维见 [OPERATIONS.md](./OPERATIONS.md)。

工作流文件：[`cd-ftp.yml`](../.github/workflows/cd-ftp.yml)、[`ci.yml`](../.github/workflows/ci.yml)、[`docs-guard.yml`](../.github/workflows/docs-guard.yml)、[`security-audit.yml`](../.github/workflows/security-audit.yml)。

## 目录

- [1. 怎么发版](#1-怎么发版)
- [2. 需要在 GitHub 配置什么](#2-需要在-github-配置什么)
- [3. 部署包里有什么、怎么生效](#3-部署包里有什么怎么生效)
- [4. 安全](#4-安全)
- [5. 回滚](#5-回滚)
- [6. 排障速查](#6-排障速查)
- [7. FTP 被动模式排障（首次联调必看）](#7-ftp-被动模式排障首次联调必看)
- [8. CI/CD 触发策略](#8-cicd-触发策略)

## 1. 怎么发版

1. 把 `package.json` 的版本号和 `CHANGELOG.md` 改好，合并到 `main`，等 CI 通过；
2. 在 GitHub 上建 tag（`vX.Y.Z`）并**发布 Release**。只推 tag、不发布 Release 不会触发；
3. 工作流构建并上传；服务器上的机器人校验通过后，私信超管「发现新版本」卡片；
4. 默认等 10 分钟后自动替换并重启，也可以在卡片上点「立即应用并重启」或「取消」。

也可以手动触发：Actions → `CD · FTP 发布` → Run workflow。

| 参数 | 用途 |
|---|---|
| `ref` | 要部署的 tag 或 commit，用来补发或回滚 |
| `dry_run` | 只试连接、比对差异，不写文件 |
| `mode` | `package`（默认）传一个部署包；`files` 逐文件上传，用于应急或老版本服务器首次升级 |
| `full_gate` | 不复用 CI 结论，强制重跑全部检查 |

## 2. 需要在 GitHub 配置什么

在仓库 Settings → Secrets and variables → Actions 里配置：

| 名称 | 类型 | 必须 | 说明 |
|---|---|---|---|
| `FTP_SERVER` | Secret | ✅ | FTP / FTPS 主机名或 IP |
| `FTP_USERNAME` | Secret | ✅ | 建议用只能访问目标目录的专用账号 |
| `FTP_PASSWORD` | Secret | ✅ | 该账号的密码 |
| `FTP_SERVER_DIR` | Variable | ✅ | 服务器目标目录，以 `/` 开头和结尾，例如 `/apps/qq-group-ops/` |
| `FTP_PROTOCOL` | Variable | | 默认 `ftps`（显式 TLS）；`ftp` 是明文，不推荐 |
| `FTP_PORT` | Variable | | 默认 `21` |

部署任务挂在 `production-ftp` 这个 Environment 上。建议在 Settings → Environments 里给它配上审批人，并把三个 Secret 放在这个 Environment 里，这样只有放行后的部署任务才能读到凭据。

## 3. 部署包里有什么、怎么生效

工作流每次只传两个文件（ADR-0065）：

1. `incoming/deploy-<版本>.tgz`：部署包；
2. `incoming/deploy-<版本>.json`：投递标记，含版本、commit、sha256、构建指纹。**最后上传**，它出现才说明包已经传完整。

部署包内容：

```text
dist/               编译后的后端，含构建自证 dist/build-info.json
web/dist/           管理后台网页，由管理 API 直接托管
scripts/            班级索引、重启助手等脚本
pnpm-lock.yaml      依赖锁定文件
.env.example        配置模板
```

不会上传源码、文档、测试、sourcemap，也不会碰服务器上的 `.env`、`data/`、`logs/`。

机器人发现投递标记后：

1. 校验 sha256，再核对解包后的构建指纹；不符就拒绝，并私信超管，运行中的服务不受影响；
2. 私信「发现新版本」卡片，等待 `deployRestartDelayMinutes`（默认 10 分钟）；
3. 整目录替换 `dist/`、`web/dist/`、`scripts/`，然后重启；
4. 把包归档到 `data/packages/`，保留最近 3 个，供回滚使用。

关闭 `autoRestartOnDeploy` 后仍会提醒，但不会自动应用。

> **依赖有变化时要多做一步**：部署包不含 `node_modules`，也不更新服务器上的 `package.json`。生产依赖有增减或升级时，先更新服务器上的 `package.json`（用 `mode=files` 或手工上传），再执行 `pnpm install --prod`。

改工作流时要守住两条（都出过事故，见 ADR-0057）：

- 四个 FTP 上传步骤的 `state-name` 必须两两不同，否则后一步会把前一步传的文件从服务器删掉；
- 删除 `.map` 必须在计算构建指纹之前，否则指纹永远对不上。

`mode=files` 上传的是同样的产物，但逐个文件写入，没有整包校验，最后单独传 `package.json` 作为版本标记。它有两个用途：部署包流程出问题时应急；服务器还在运行没有安装器的老版本（0.27.x 及以前）时完成首次升级，步骤见 [OPERATIONS.md](./OPERATIONS.md) 的「首跳」。

## 4. 安全

### 已经落实

`test/workflows.test.ts` 会检查其中的关键约束：

- 工作流只有 `contents: read`，CD 另有 `actions: read` 用来查询 CI 结论，没有任何写权限；
- checkout 不保留凭据，FTP 凭据只从 Secrets 读取；
- 默认加密传输，部署前必须通过检查；
- 同一 ref 的部署排队执行；
- 只上传白名单内的文件，且不删除服务器上的其它文件；
- 所有 Action 固定到版本标签，不用 `@main`，不用 `pull_request_target`。

### 建议在平台和服务器侧再做

1. 服务器支持的话，用 SFTP / SSH 代替 FTP；
2. FTP 账号只允许访问目标目录，禁用 shell 和匿名登录；
3. 给 `v*` tag 加保护规则，只有维护者能推；
4. 定期轮换 FTP 密码，人员变动时立即更换；
5. 需要更严格的供应链控制时，把 Action 固定到 commit SHA。

### Dependabot PR 怎么审

| PR 类型 | 处理 |
|---|---|
| 开发依赖 | CI 通过即可合并；大版本先看变更说明 |
| `@types/node` | 大版本必须与运行时 Node 一致（目前是 24），已在配置里忽略大版本更新 |
| 生产依赖（`pg`、`fastify`） | 先看上游变更说明，合并后要在真实环境跑一遍 |
| CI 用到的 Action | CI 通过即可合并 |
| 只在 CD 用到的 Action | CI 覆盖不到，合并后手动触发一次 CD 确认 |

## 5. 回滚

**首选：机器人自己回滚。** 私信 `/status proc` 后点「回滚上一版」，或在后台「运行状态」页点「回滚到 vX」。它会重新应用 `data/packages/` 里的上一个包。

**备选：重新部署旧版本。** 手动触发工作流，`ref` 填旧 tag。同样会先提醒、再等宽限期；着急就点「立即应用并重启」。

两种方式都只换程序，不会回退数据库。升级改过数据时，用备份恢复，见 [OPERATIONS.md](./OPERATIONS.md)。机器人起不来时的手工处理见同一文档的「手工救急：包化部署」。

## 6. 排障速查

| 现象 | 先看 |
|---|---|
| 发布了但工作流没跑 | 是否真的发布了 Release（草稿和只推 tag 都不算） |
| `Timeout when trying to open data connection` | FTP 被动模式问题，见第 7 节 |
| `缺少配置：FTP_SERVER_DIR(variable)` | 它要配成 Variable，不是 Secret |
| 连接失败或 TLS 报错 | `FTP_PROTOCOL` 与服务器是否匹配，证书是否有效 |
| 上传成功但没有收到新版本卡片 | 机器人是否在运行；`incoming/` 里两个文件是否齐全；有没有 `*.failed-*` 文件 |
| 新版本起不来 | 依赖是否有变化（见第 3 节）；`.env` 是否完整；`node dist/main.js --check` 的输出 |
| 版本号是新的、行为是旧的 | 用 OPERATIONS 的「三连 `grep -c`」确认产物 |
| 需要看逐文件传输细节 | 把工作流里的 `log-level` 临时改成 `verbose` |

## 7. FTP 被动模式排障（首次联调必看）

失败长这样：

```
Making changes to N files/folders to sync server state     ← 登录、列目录、建目录都成功
Error: None of the available transfer strategies work.
       Last error response was 'Error: Timeout when trying to open data connection to ***:39575'
```

**含义**：FTP 的控制连接（21）通、账号有写权限，但**传文件要另开一条数据连接**（被动模式 PASV/EPSV），
服务器回了端口（示例里的 `39575`）而客户端连不上 → 超时。换 Action 也没用，
**必须在服务端或网络层修**。（GitHub runner 无法用主动模式 PORT —— runner 不接受入站连接。）

按顺序检查：

1. **服务端被动端口范围已配置**（pure-ftpd 示例）：
   ```ini
   PassivePortRange          39000 40000
   # 服务器在 NAT/路由器后面时**必须**打开下面这行，否则 PASV 回内网地址，客户端连不上
   # ForcePassiveIP          <服务器公网 IP>
   ```
   改完 `systemctl restart pure-ftpd`（宝塔面板改完记得点保存并重启服务）。

2. **防火墙 / 云安全组放行这段 TCP 端口**（只有 21 通是不够的）：
   ```bash
   # firewalld
   firewall-cmd --permanent --add-port=39000-40000/tcp && firewall-cmd --reload
   # ufw
   ufw allow 39000:40000/tcp
   # iptables
   iptables -I INPUT -p tcp --dport 39000:40000 -j ACCEPT
   ```
   **云安全组**（阿里云/腾讯云/宝塔的「安全」页）同样要放行 `39000-40000/tcp`；
   来源可以先限自己 IP + GitHub Actions 出网 IP（Actions 出口 IP 不固定，最省事是 `0.0.0.0/0` 后按日志再收紧）。

3. **从外部验证数据端口真的通**（在国内机器上执行，或让同事在别的网络试）：
   ```bash
   # 先看服务器回哪个 IP/端口（登录后发 PASV）
   ftp -p <host> 21     # 登录后执行：quote PASV
   # 再直接连那个端口，能建立 TCP 就算通了
   nc -vz <host> <PASV 返回的端口>
   ```

4. **在 Actions 里空跑验证**（不写服务器文件）：
   Actions → `CD · FTP 发布` → Run workflow → 勾 **`dry_run`** → 观察是否还报数据连接超时。
   工作流带 `timeout: 120000`，`dry_run` 会走完 PASV 数据连接与差异比对。
   `log-level` 平时是 `standard`（打包成 2 个文件后日志量没必要那么大，也少占排队时间）；
   要连 PASV/EPSV 交互细节一起看，临时把它改回 `verbose`。

> 如果这段端口**实在没法开**（例如服务器在严格的内网策略后面），换 **SFTP/SSH** 是更省心的路：
> 单条连接、无被动端口、无 NAT 伪装问题；代价是要在服务器上放一把部署专用 SSH 公钥，
> 并给仓库加 `SSH_PRIVATE_KEY` 等 Secrets。

## 8. CI/CD 触发策略

| 改了什么 | 跑什么 |
|---|---|
| 代码、测试、`web/`、工作流、依赖、`.env.example` 等 | CI 全量检查：类型检查、全部测试、构建、网页三项 |
| 只有 `docs/**` 和 `*.md` | 只跑文档守卫：隐私扫描与工作流检查 |
| 两者都改 | 两个都跑 |
| 同一分支连续推送 | 只保留最后一次运行 |
| 发布 Release 或手动触发 CD | 同一 commit 的 CI 已通过就复用结论，只重新构建；查不到就跑全部检查 |
| 只推 tag | 不触发 |
| 每周 | 依赖安全审计与 Dependabot |

理由见 ADR-0067。注意：

- 合并前要在本地跑过 `pnpm typecheck` 和 `pnpm test`，改了网页再跑 `pnpm web:typecheck`、`web:test`、`web:build`；
- 如果分支保护把 CI 设为必需检查，纯文档的 PR 会一直等不到它，需要把文档守卫也加为必需检查；
- 本地复现文档守卫：

  ```bash
  node node_modules/vitest/vitest.mjs run --configLoader runner test/privacyGuard.test.ts test/workflows.test.ts
  ```
