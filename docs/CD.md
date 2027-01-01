# 自动发布（CD）

中文 | [English](./en/CD.md)

在 GitHub 发布 Release 后，工作流会构建产物并通过 SSH（SFTP）传到服务器，机器人自己完成替换和重启。
也可以不用 SSH，让机器人自己从 Release 下载，见[让机器人自己下载](#让机器人自己下载)。
服务器的首次安装与日常运维见 [OPERATIONS.md](./OPERATIONS.md)。

工作流文件：[`cd-ssh.yml`](../.github/workflows/cd-ssh.yml)、[`ci.yml`](../.github/workflows/ci.yml)、[`docs-guard.yml`](../.github/workflows/docs-guard.yml)、[`security-audit.yml`](../.github/workflows/security-audit.yml)。

## 目录

- [1. 怎么发版](#1-怎么发版)
- [2. 需要在 GitHub 配置什么](#2-需要在-github-配置什么)
- [3. 部署包里有什么、怎么生效](#3-部署包里有什么怎么生效)
- [4. 安全](#4-安全)
- [5. 回滚](#5-回滚)
- [6. 排障速查](#6-排障速查)
- [7. CI/CD 触发策略](#7-cicd-触发策略)

## 1. 怎么发版

1. 跑 `pnpm lines:update` 更新内置的下载线路清单（取不到就用仓库里的，不用等），
   再把 `package.json` 的版本号和 `CHANGELOG.md` 改好，合并到 `main`，等 CI 通过；
2. 在 GitHub 上建 tag（`vX.Y.Z`）并**发布 Release**。只推 tag、不发布 Release 不会触发。
   标题只写版本号（`X.Y.Z`），正文写更新内容，见下面的[Release 正文](#release-正文)；
3. 工作流构建并上传；服务器上的机器人校验通过后，私信超管「发现新版本」卡片；
4. 默认等 10 分钟后自动替换并重启，也可以在卡片上点「立即应用」或「取消」。

### Release 正文

每个 Release 都要写更新内容，不能留空，也不能只写一句「见变更日志」。

- 照抄 `CHANGELOG.md` 里这个版本的一节，不带版本号那行标题。保留「新增」「变更」「修复」的分组。
- 升级前要备份、要改配置或要手工操作时，写在最前面。
- 发布后打开 Release 页面看一遍，确认正文完整。漏写时直接编辑正文，不会再次触发部署。

### 手动触发

也可以手动触发：Actions → `CD · SSH 发布` → Run workflow。

| 参数 | 用途 |
|---|---|
| `ref` | 要部署的 tag 或 commit，用来补发或回滚 |
| `dry_run` | 只试连接，试写一个小文件后删除，不上传部署包 |
| `full_gate` | 不复用 CI 结论，强制重跑全部检查 |

## 2. 需要在 GitHub 配置什么

在仓库 Settings → Secrets and variables → Actions 里配置：

| 名称 | 类型 | 必须 | 说明 |
|---|---|---|---|
| `SSH_HOST` | Secret | ✅ | 服务器域名或 IP |
| `SSH_USER` | Secret | ✅ | 上传专用账号 |
| `SSH_PRIVATE_KEY` | Secret | ✅ | 发版专用私钥，完整粘贴，含首尾两行 |
| `SSH_KNOWN_HOSTS` | Secret | ✅ | 服务器主机指纹，格式同 `known_hosts`：`<主机> ssh-ed25519 …` |
| `SSH_PORT` | Variable | | 默认 `22`；不是 22 时，指纹里的主机要写成 `[<主机>]:<端口>` |
| `SSH_UPLOAD` | Variable | | 写 `off` 后，发布 Release 时不再经 SSH 上传 |

四个 Secret 放在 `production` 这个 Environment 里（Settings → Environments），只有部署任务能读到。需要人工放行时，在同一页给它配审批人。

### 服务器上的上传账号

单独建一个账号，不要用 root 或运行机器人的账号。它只能用 SFTP，只看得到投递目录：

```text
/srv/qq-deploy/            root 所有，权限 755（chroot 的要求）
/srv/qq-deploy/incoming/   上传账号可写；属组是运行机器人的用户，权限 2770
<部署目录>/incoming        软链接，指向上面这个目录
```

`/etc/ssh/sshd_config.d/` 下加一个文件（账号名按实际替换），`sshd -t` 通过后再 reload：

```text
Match User <上传账号>
    ChrootDirectory /srv/qq-deploy
    ForceCommand internal-sftp -u 0007
    AuthenticationMethods publickey
    AuthorizedKeysFile /etc/ssh/authorized_keys.d/%u
    DisableForwarding yes
    PermitTTY no
Match all
```

指纹要在服务器上直接读 `/etc/ssh/ssh_host_ed25519_key.pub`，不要只信 `ssh-keyscan` 的结果。
配好后手动运行一次工作流并勾选 `dry_run`，确认能连上。

### 让机器人自己下载

每次发布 Release，工作流都会把部署包 `deploy-<版本>.tgz` 附在 Release 上。打开热改项 `pullReleases` 后，机器人每 10 分钟查一次最新的 Release：

- 版本比正在运行的新，就下载到 `incoming/`，之后的校验、提醒、等待和 SSH 上传时一样；
- 下载走 `downloadMirror` 选的线路。版本号、大小和 SHA-256 只从 GitHub 官方接口取，镜像给的文件对不上就不用；
- 同一个部署包只处理一次。取消或回滚之后不会再拉回来，重新运行发布工作流才会；
- 连着 3 次没下成会私信超管，之后继续每 10 分钟试一次。

没有改过代码、也没有配过 SSH 上传的，不用在 GitHub 上配置任何东西，做下面的前两步就行。用 Docker 安装的不适用，见[升级](./OPERATIONS.md#升级)。

从 SSH 上传换过来：

1. 确认服务器能访问 `https://api.github.com/`；
2. 私信机器人 `/config set pullReleases on`；
3. 下一次发布走通以后，在仓库 Settings → Secrets and variables → Actions → Variables 里加 `SSH_UPLOAD`，值写 `off`。

设成 `off` 以后，发布 Release 不再经 SSH 上传，手动触发仍会上传，可以在 GitHub 连不上时补传。两种方式同时开着也不会重复更新。

> **注意**：机器人只从本项目的仓库下载。自己改过代码的，不要打开 `pullReleases`，否则会被本项目的新版本覆盖。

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
CHANGELOG.md        变更日志，新版本提醒从里面取更新内容
```

不会上传源码、其他文档、测试、sourcemap，也不会碰服务器上的 `.env`、`data/`、`logs/`。

机器人发现投递标记后：

1. 校验 sha256，再核对解包后的构建指纹；不符就拒绝，并私信超管，运行中的服务不受影响；
2. 私信「发现新版本」卡片，附上从当前版本到新版本的更新内容，等待 `deployRestartDelayMinutes`（默认 10 分钟）；
3. 整目录替换 `dist/`、`web/dist/`、`scripts/`，然后重启；
4. 把包归档到 `data/packages/`，保留最近 3 个，供回滚使用。

关闭 `autoRestartOnDeploy` 后仍会提醒，但不会自动应用。

> **依赖有变化时要多做一步**：部署包不含 `node_modules`，也不更新服务器上的 `package.json`。生产依赖有增减或升级时，先手工更新服务器上的 `package.json` 和 `pnpm-lock.yaml`，再执行 `pnpm install --prod`。

改工作流时要守住两条：

- 投递标记必须最后落地，两个文件都先传成 `*.part` 再改名，否则机器人会看到没传完的包；
- 删除 `.map` 必须在计算构建指纹之前，否则指纹永远对不上。

## 4. 安全

### 已经落实

`test/workflows.test.ts` 会检查其中的关键约束：

- 工作流只有 `contents: read`，CD 另有 `actions: read` 用来查询 CI 结论。只有把部署包附到 Release 的那个任务能写仓库内容；
- checkout 不保留凭据，SSH 凭据只从 Secrets 读取，主机指纹对不上就拒绝连接；
- 部署前必须通过检查；
- 同一 ref 的部署排队执行；
- 只上传白名单内的文件；
- 所有 Action 固定到版本标签，不用 `@main`，不用 `pull_request_target`。

### 建议在平台和服务器侧再做

1. 上传账号只给 SFTP、只能写 `incoming/`（见第 2 节）；
2. 给 `production` 环境配审批人；
3. 给 `v*` tag 加保护规则，只有维护者能推；
4. 定期更换发版密钥，人员变动时立即更换；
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

**首选：机器人自己回滚。** 私信 `/status proc` 后点「回滚上一版本」，或在后台「运行状态」页点「回滚到 vX」。它会重新应用 `data/packages/` 里的上一个包。

**备选：重新部署旧版本。** 手动触发工作流，`ref` 填旧 tag。同样会先提醒、再等宽限期；着急就点「立即应用」。

两种方式都只换程序，不会回退数据库。升级改过数据时，用备份恢复，见 [OPERATIONS.md](./OPERATIONS.md)。机器人起不来时的手工处理见同一文档的「手工救急：包化部署」。

## 6. 排障速查

| 现象 | 先看 |
|---|---|
| 发布了但工作流没跑 | 是否真的发布了 Release（草稿和只推 tag 都不算） |
| `缺少配置：…` | 四个 Secret 是否都在 `production` 环境里 |
| `Connection timed out` | 防火墙和云安全组是否放行 SSH 端口；GitHub 的出口 IP 不固定 |
| `Host key verification failed` | 服务器重装或换过主机密钥：核对新指纹后更新 `SSH_KNOWN_HOSTS` |
| `Permission denied (publickey)` | 私钥是否完整（含首尾两行），公钥是否装在上传账号上 |
| 传完报 `Permission denied` | `incoming/` 是否归上传账号可写 |
| 上传成功但没有收到新版本卡片 | 机器人是否在运行；`incoming/` 里两个文件是否齐全；有没有 `*.failed-*` 文件 |
| 打开了 `pullReleases` 却没有收到新版本卡片 | Release 上有没有附 `deploy-<版本>.tgz`；日志里的 `release-puller` |
| 新版本起不来 | 依赖是否有变化（见第 3 节）；`.env` 是否完整；`node dist/main.js --check` 的输出 |
| 版本号是新的、行为是旧的 | 按 [OPERATIONS.md](./OPERATIONS.md) 的「确认更新真的生效」核对构建指纹 |

## 7. CI/CD 触发策略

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
