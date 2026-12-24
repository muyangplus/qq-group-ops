# 贡献指南

中文 | [English](CONTRIBUTING.en.md)

感谢参与 QQ Group Ops。本文讲怎么准备环境、提交前要过哪些检查，以及代码、文档和提交的约定。
代码结构、怎么加指令和模块见[开发指南](docs/DEVELOPMENT.md)。

## 目录

- [可以怎么参与](#可以怎么参与)
- [第一次提交代码](#第一次提交代码)
- [准备环境](#准备环境)
- [提交前检查](#提交前检查)
- [代码约定](#代码约定)
- [文档约定](#文档约定)
- [行文：不写自证式声明](#行文不写自证式声明)
- [分支与提交](#分支与提交)
- [Pull Request](#pull-request)
- [安全](#安全)
- [许可证](#许可证)

## 可以怎么参与

不写代码也能帮上忙：

| 想做什么 | 怎么做 |
|---|---|
| 报告问题 | 按 [Bug 提交说明](docs/BUG-REPORT.md)新建 Issue |
| 提功能建议 | 新建 Issue，选「功能建议」，写清楚在什么场景下需要 |
| 改文档、纠正错字或翻译 | 直接提 Pull Request，写法见[文档约定](#文档约定) |
| 在真实群里验证功能 | 按[真实环境验收清单](docs/ACCEPTANCE.md)试，把结果写进 Issue |
| 修 Bug、做功能 | 见[第一次提交代码](#第一次提交代码) |

小的修复可以直接提 Pull Request。新功能、改数据库结构、改现有行为这类较大的改动，先开 Issue 说明想法，商量好再动手，免得白做。
项目只用 QQ 官方开放平台 API，依赖个人号协议端的功能不会合入，见[明确不做](README.md#明确不做)。

## 第一次提交代码

1. 在 GitHub 上 Fork 本仓库，把自己的 Fork 克隆到本地。
2. 按[准备环境](#准备环境)装好依赖，先跑一遍 `pnpm test`，确认改动之前是通过的。
3. 从最新的 `main` 新建分支：`git switch -c fix/<名称>`。
4. 改代码并补测试。修 Bug 时，先写一个能重现问题的测试。
5. 跑完[提交前检查](#提交前检查)，按[分支与提交](#分支与提交)的格式提交。
6. 推送到自己的 Fork，向本仓库的 `main` 提 Pull Request，按模板填写。

没有 QQ 机器人账号也能开发：测试不连接 QQ，大部分改动靠测试就能验证。

## 准备环境

需要 Git、pnpm 和 Node.js 24 以上，程序用到了内置的 `node:sqlite`。Docker 只在要试 PostgreSQL 时需要。

```bash
corepack enable
pnpm install
```

默认 npm 源连不上时：

```bash
pnpm install --registry=https://registry.npmmirror.com
```

## 提交前检查

```bash
pnpm typecheck
pnpm test
pnpm build
```

改了管理后台网页（`web/`）时再跑：

```bash
pnpm web:install     # 第一次才需要，网页有自己的一套依赖
pnpm web:typecheck
pnpm web:test
pnpm web:build
```

只改文档时，跑文档守卫就行，见[文档规范](docs/STYLE.md#9-提交前检查)。

## 代码约定

- 用 TypeScript，缩进 2 个空格。
- 优先写纯函数和可以单独测试的服务，不把业务逻辑写进入口文件。
- 接 QQ 的代码和业务代码分开，依赖方向见[架构设计](docs/ARCHITECTURE.md)。
- 用到 QQ 官方接口时，先对照[官方文档](https://bot.q.qq.com/wiki/develop/api-v2/)核对请求和返回，再写代码。

## 文档约定

写法统一按[文档规范](docs/STYLE.md)，每份文档管什么见[文档索引](docs/README.md)。改代码时同步更新：

| 改了什么 | 更新哪里 |
|---|---|
| 用户能感知的行为 | [CHANGELOG.md](CHANGELOG.md) 的 `Unreleased` |
| 指令用法 | [指令参考](docs/COMMANDS.md)，群规则写在[群规则](docs/GROUP-RULES.md) |
| 配置项 | [配置说明](docs/CONFIGURATION.md)；核心项还要改 `.env.example` |
| 重要的设计取舍 | [关键决策记录](docs/DECISIONS.md)，追加一条 ADR |
| 要在真实群里确认的行为 | [真实环境验收清单](docs/ACCEPTANCE.md) |

改的文档有英文版时，在同一个 PR 里一起更新。中英文只写得了一种的话，在 PR 里说明。

## 行文：不写自证式声明

自证式声明是对「这个东西自己」的多余解释，读者已经知道，不用再说。代码注释、卡片文案、文档和提交信息都适用。

| 反例 | 为什么删 | 正确写法 |
|---|---|---|
| 只有全局超管能看到的卡片上写「该命令仅全局超管可用」 | 能看到的只有全局超管，这句话没有信息量 | 直接写功能本身 |
| CHANGELOG 里写「本次 Release 会触发部署」 | 读者想知道这个版本改了什么 | 只写变更，部署方式写在[自动发布](docs/CD.md) |
| 「已连续 3 次检测到，说明上传完成」 | 内部判断过程不是用户要的信息 | 「已就绪」 |
| 注释里复述代码，例如 `// 返回 true` | 同义反复 | 删掉 |

提交信息只写改了什么、为什么改，不写「这个提交不影响 X」。

## 分支与提交

- 主分支是 `main`，改动都走 Pull Request。
- 分支名写成 `feat/<名称>`、`fix/<名称>` 或 `docs/<名称>`。
- 提交信息用中文的 Conventional Commits，代码和文档分开提交：
  - `feat(审批): 支持自定义拒绝理由`
  - `fix(规则): 修复空关键词列表报错`
  - `docs(配置): 更新热改项说明`

## Pull Request

- 一个 Pull Request 只做一件事，不顺手改无关的代码。
- 写清楚背景、做法和怎么验证的，有对应的 Issue 就关联上。
- 改了界面或卡片时，附上截图。
- 还没做完可以先开成草稿。收到意见后在同一个分支上继续提交，不用另开。
- 类型检查、测试和构建都要通过。
- 不要提交密钥、真实群号、用户隐私数据和聊天原文。

## 安全

发现安全漏洞时按[漏洞报告方式](SECURITY.md)处理，不要开公开 Issue。

## 许可证

贡献代码即表示同意以 [Apache-2.0](LICENSE) 发布。
