# QQ Group Ops

中文 | [English](README.en.md)

[![CI 状态](https://github.com/muyangplus/qq-group-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/muyangplus/qq-group-ops/actions/workflows/ci.yml)
[![最新版本](https://img.shields.io/github/v/release/muyangplus/qq-group-ops?label=%E7%89%88%E6%9C%AC)](https://github.com/muyangplus/qq-group-ops/releases/latest)
[![许可证](https://img.shields.io/github/license/muyangplus/qq-group-ops?label=%E8%AE%B8%E5%8F%AF%E8%AF%81)](LICENSE)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)

> 基于 QQ 官方开放平台 API 的开源 QQ 群管理与运营平台：入群审批、内容审核、处罚申诉、活动报名、群投票、信息收集、定时发言，附网页管理后台。

只使用 QQ 官方开放平台 API，不使用 OneBot、NapCat、Lagrange 等个人号协议端。

## 能做什么

| 功能 | 说明 |
|---|---|
| 入群审批 | 在私信卡片、指令或后台里通过、拒绝；可按班级、姓名、正则、学院、年级和名单自动处理；机器人离线期间漏掉的申请会补上 |
| 内容审核 | 关键词与正则命中后，可任意组合警告、撤回、禁言、踢出、拉黑；可选处理刷屏，拦链接、群号和分享卡片，屡犯加重；全局规则加单群覆盖，可按时段切换，改之前能先试一试 |
| 处罚与申诉 | 每次处罚有记录，可在卡片上解除或调整；当事人可以申诉；本群 / 全局黑名单 |
| 活动报名 | 发布活动、一键报名、候补、学院与年级限制、统计图、名单导出 |
| 定时发言 | 群管理员按 cron 时间表给自己的群发消息，默认关闭 |
| 群投票 | 群管理员发起，成员点按钮投票，每人一票，到点自动公布结果 |
| 信息收集表 | 群管理员出题，成员在私信里填写，后台查看和导出 |
| 举报和意见 | 成员私信提交，审核员处理，不自动处罚；每群默认关闭 |
| 通知中心 | 按话题订阅入群申请、处罚、活动等私信通知，也可以订阅每日、每周小结 |
| 私信问答 | 私信按关键词自动回答常见问题，内容在后台维护 |
| 管理后台 | 网页上审批、改规则、看审计与报表、管活动、改配置；两种外观可切换，支持深色模式 |
| 运维 | 自检、部署监测、失败回滚、临时静默、数据迁移、个人数据导出与匿名化 |

群里**只回应审核员及以上**的指令，普通成员请私信机器人；关键词审查对所有成员照常执行。

## 项目状态

- 核心功能都已实现，并已部署运行。最新版本与每次改动见[变更日志](CHANGELOG.md)。
- 不少功能还没有在真实群里逐项验证，清单、已知限制和后续计划见[待办与已知限制](TODO.md)。
- 部分能力取决于官方是否给机器人开通（自定义按钮、移出成员、官方黑名单），没开通时会自动降级或在日志里说明。
- 官方没有内容安全接口，所以不审查图片内容；链接、群号和分享卡片用本地规则拦。AI 辅助审核暂未实现。

## 快速开始

需要 Node.js 24+ 和 pnpm。

```bash
corepack enable
pnpm install
cp .env.example .env     # 填 QQ_BOT_APP_ID、QQ_BOT_CLIENT_SECRET、ADMIN_USER_IDS
pnpm build && pnpm start # 本地开发用 pnpm dev
```

默认使用 SQLite，不用另外装数据库。启动后先做三件事：

1. 私信机器人 `/bind qq <你的QQ号>`，再发 `/myperm` 确认自己是全局超级管理员（全局超管）。
2. 在群里发 `/bind group <群号>` 绑定群，发 `/rules` 配置规则。
3. 用 `/perm grant admin <群号> <QQ号>` 指定群管理员。

群里不带 `@` 的指令和普通消息要能被识别，需要群管理员在机器人资料页开启「接收所有消息」。

Docker 部署、Webhook 模式、反向代理、管理后台、备份与升级见 [运维与部署](docs/OPERATIONS.md)。

## 配置

- **核心项**写在 `.env`：密钥、数据库、监听口、日志，改完要重启。
- **热改项**存在数据库：保留期、扫描周期、定时发言开关等，私信 `/config` 或在后台「配置」页修改，立即生效。

`.env` 里不要写行尾注释（`KEY=value # 说明` 会把说明当成值），也不要把真实值写进 `.env.example`。逐项说明见 [配置说明](docs/CONFIGURATION.md)。

## 权限

| 角色 | 范围 | 能做什么 |
|---|---|---|
| 全局超管 | 全平台 | 全部功能，包括授权、全局规则、平台配置、管理后台里的所有群 |
| 本群超管 | 单个群 | 该群内的全部管理功能，没有跨群能力 |
| 群管理员 | 单个群 | 审批、改规则、活动、定时发言、导出 |
| 审核员 | 单个群 | 看待审批与审计、处理处罚与申诉、本群黑名单 |

四种角色都能登录管理后台，后三种只看得到自己的群。
角色全部用 `/perm` 手工授予，不会因为某人是 QQ 群主就自动获得。详见 [指令参考](docs/COMMANDS.md#角色与权限)。

## 技术栈

| 组件 | 选型 |
|---|---|
| 运行时 | Node.js 24+（内置 `node:sqlite`）、TypeScript、pnpm |
| 服务端 | Fastify；原生 `fetch` 与 WebSocket 接官方接口 |
| 数据库 | SQLite（默认）/ PostgreSQL 16（可选） |
| 管理后台网页 | Vite + Vue 3 + TypeScript + Tailwind CSS 3（`web/`，独立依赖） |
| 测试 | Vitest |
| 部署 | GitHub Actions 打包发布，或 Docker Compose |

## 文档

完整清单见[文档索引](docs/README.md)，常用的有：

**使用与管理**

- [指令参考](docs/COMMANDS.md)：全部指令的用法、权限与行为
- [群规则](docs/GROUP-RULES.md)：入群审批、内容审核和欢迎语的每一项怎么设
- [管理后台功能对照](docs/ADMIN-BACKEND.md)：每个指令在网页上对应哪一页

**部署与运维**

- [运维与部署](docs/OPERATIONS.md)：安装、启动、升级、备份、排障
- [配置说明](docs/CONFIGURATION.md)：`.env`、`/config`、数据库表
- [自动发布](docs/CD.md)：发 Release 后怎么部署到服务器
- [真实环境验收清单](docs/ACCEPTANCE.md)、[真机跑批手册](docs/REAL-MACHINE-RUN.md)、[真机速查清单](docs/REAL-MACHINE-CHECKLIST.md)

**开发**

- [贡献指南](CONTRIBUTING.md)、[Bug 提交说明](docs/BUG-REPORT.md)、[文档规范](docs/STYLE.md)、[开发指南](docs/DEVELOPMENT.md)、[架构设计](docs/ARCHITECTURE.md)
- [管理 API](docs/ADMIN-API.md)、[卡片标准](docs/CARD-STANDARD.md)、[关键决策记录](docs/DECISIONS.md)

**项目与合规**

- [待办与已知限制](TODO.md)、[路线图](docs/ROADMAP.md)、[变更日志](CHANGELOG.md)
- [安全与依赖审计](docs/SECURITY.md)、[数据合规建议](docs/DATA-COMPLIANCE.md)、[漏洞报告方式](SECURITY.md)

## 明确不做

- 不使用个人号协议端。
- 不默认长期保存聊天原文。
- 官方能力没有确认之前，不承诺依赖它的功能。

## 许可证

[Apache-2.0](LICENSE)
