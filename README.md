<img src="docs/images/icon.png" alt="QQ Group Ops 图标" width="96">

# QQ Group Ops

中文 | [English](README.en.md) | [项目主页](https://www.muyangplus.top/projects/qq-group-ops/)

[![CI 状态](https://github.com/muyangplus/qq-group-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/muyangplus/qq-group-ops/actions/workflows/ci.yml)
[![最新版本](https://img.shields.io/github/v/release/muyangplus/qq-group-ops?label=%E7%89%88%E6%9C%AC)](https://github.com/muyangplus/qq-group-ops/releases/latest)
[![许可证](https://img.shields.io/github/license/muyangplus/qq-group-ops?label=%E8%AE%B8%E5%8F%AF%E8%AF%81)](LICENSE)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![QQ 官方 API](https://img.shields.io/badge/QQ-%E5%AE%98%E6%96%B9%20API-12B7F5)](https://bot.q.qq.com/wiki/develop/api-v2/)

> 基于 QQ 官方开放平台 API 的开源 QQ 群管理与运营平台：入群审批、内容审核、处罚申诉、活动报名、群投票、信息收集、定时发言，附网页管理后台。

只使用 QQ 官方开放平台 API，不使用 OneBot、NapCat、Lagrange 等个人号协议端。

## 功能

| 功能 | 说明 |
|---|---|
| 入群审批 | 在私信卡片、指令或后台里通过、拒绝；可按班级、姓名、正则、学院、年级和名单自动处理；机器人离线期间漏掉的申请会补上 |
| 内容审核 | 关键词与正则命中后，可任意组合警告、撤回、禁言、移出群、拉黑；可选处理刷屏，拦截链接、群号和分享卡片，屡犯加重；全局规则加单群覆盖，可按时段切换，修改前可以先做规则测试 |
| 处罚与申诉 | 每次处罚有记录，可在卡片上解除或调整；当事人可以申诉；本群 / 全局黑名单 |
| 活动报名 | 发布活动、一键报名、候补、学院与年级限制、统计图、名单导出 |
| 定时发言 | 群管理员按 cron 时间表给自己的群发消息，默认关闭 |
| 群投票 | 群管理员发起，成员点按钮投票，每人一票，到点自动公布结果 |
| 信息收集表 | 群管理员出题，成员在私信里填写，后台查看和导出 |
| 举报与意见 | 成员私信提交，审核员处理，不自动处罚；每群默认关闭 |
| 通知中心 | 按话题订阅入群申请、处罚、活动等私信通知，也可以订阅每日、每周小结 |
| 私信问答 | 私信按关键词自动回答常见问题，内容在后台维护 |
| 管理后台 | 网页上审批、改规则、看审计与报表、管活动、改配置；两种外观可切换，支持深色模式 |
| 运维 | 自检、自动更新、失败回滚、每日备份、临时静默、数据迁移、个人数据导出与匿名化 |

群里**只回应审核员及以上**的指令，普通成员请私信机器人；关键词审查对所有成员照常执行。

不少功能还没有在真实群里逐项验证，进度和已知限制见[待办与已知限制](TODO.md)。

## 界面

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.png">
  <img src="docs/images/dashboard-light.png" alt="管理后台的工作台，列出待处理的入群申请、申诉和报名中的活动">
</picture>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/pending-dark.png">
    <img src="docs/images/pending-light.png" alt="入群审批页，列出每位申请人的回答和资料" width="49%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/rule-try-dark.png">
    <img src="docs/images/rule-try-light.png" alt="规则测试，显示一句话会被怎么处理、为什么" width="49%">
  </picture>
</p>

图里都是模拟数据。更多页面和手机上的样子见[界面截图](docs/images/README.md)。

## 安装

### 环境要求

- 在 [QQ 开放平台](https://q.qq.com/)创建的机器人，需要它的 AppID 和 Client Secret。
- 源码安装：Git、Node.js 24 以上、pnpm。
- Docker 安装：Git、Docker 和 Docker Compose。

默认使用 SQLite，不用另外装数据库；默认用长连接收消息，不需要公网地址。

### 1. 下载代码

```bash
git clone https://github.com/muyangplus/qq-group-ops.git
cd qq-group-ops
cp .env.example .env
```

### 2. 填写配置

编辑 `.env`，先填这两项，其余保持默认：

```bash
QQ_BOT_APP_ID=你的AppID
QQ_BOT_CLIENT_SECRET=你的ClientSecret
```

### 3. 启动

两种方式选一种。

**源码安装**：

```bash
npm install -g pnpm@11
pnpm install
pnpm build
pnpm start
```

默认 npm 源连不上时，在两条安装命令后面加上 `--registry=https://registry.npmmirror.com`。

**Docker 安装**：

```bash
docker compose up -d --build bot
docker compose logs -f bot
```

日志出现 `gateway ready: bot authenticated` 就是连上 QQ 了。

### 4. 首次设置

1. 按[初始全局超管](docs/CONFIGURATION.md#初始全局超管)取得自己的官方 ID，填进 `.env` 的 `ADMIN_USER_IDS`，然后重启。Docker 安装时，改完 `.env` 要用 `docker compose up -d bot` 才生效。
2. 私信机器人 `/myperm`，确认自己是全局超级管理员（全局超管）；再发 `/bind qq <你的QQ号>` 绑定 QQ号。
3. 把机器人拉进群，在群里 @机器人 发 `/bind group <群号>` 绑定群，再发 `/rules` 设置规则。
4. 请 QQ 群管理员在机器人资料页开启「接收所有消息」，否则机器人只收得到 @ 它的消息，关键词审查不会生效。

长期运行、网页后台、备份和升级见[运维与部署](docs/OPERATIONS.md)。

## 文档

| 想做什么 | 看哪份 |
|---|---|
| 查指令和角色权限 | [指令参考](docs/COMMANDS.md) |
| 设置入群审批、内容审核和欢迎语 | [群规则](docs/GROUP-RULES.md) |
| 使用网页后台 | [管理后台功能对照](docs/ADMIN-BACKEND.md) |
| 改配置 | [配置说明](docs/CONFIGURATION.md) |
| 长期运行、升级、备份、排障 | [运维与部署](docs/OPERATIONS.md) |
| 了解代码结构和技术选型 | [架构设计](docs/ARCHITECTURE.md) |
| 看每个版本改了什么 | [变更日志](CHANGELOG.md) |

其余文档见[文档索引](docs/README.md)。

## 参与贡献

- 提交代码或文档：[贡献指南](CONTRIBUTING.md)
- 反馈问题：[Bug 提交说明](docs/BUG-REPORT.md)
- 报告安全漏洞：[漏洞报告方式](SECURITY.md)，不要公开提 Issue

## 明确不做

- 不使用个人号协议端。
- 不默认长期保存聊天原文。
- 官方能力没有确认之前，不承诺依赖它的功能。

## 许可证

[Apache-2.0](LICENSE)

用着顺手的话，欢迎点个 Star。
