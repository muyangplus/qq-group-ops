# 开发指南

要改这个仓库的代码时先读：怎么跑起来、代码放在哪、怎么加指令和模块、测试怎么写。
分支、提交和 Pull Request 的约定见[贡献指南](../CONTRIBUTING.md)，分层规则见[架构设计](./ARCHITECTURE.md)。

## 目录

- [1. 环境与常用命令](#1-环境与常用命令)
- [2. 目录结构](#2-目录结构)
- [3. 常见改动](#3-常见改动)
- [4. 测试](#4-测试)
- [5. 卡片与交互规范](#5-卡片与交互规范)
- [6. 批量搬代码时的注意事项](#6-批量搬代码时的注意事项)
- [7. 提交前](#7-提交前)
- [8. 文档地图](#8-文档地图)

## 1. 环境与常用命令

需要 Node.js 24 以上和 pnpm。

### 机器人

| 目的 | 命令 |
|---|---|
| 本地开发，改代码自动重启 | `pnpm dev`，读 `.env` |
| 类型检查（源码和测试） | `pnpm typecheck` |
| 全部测试 | `pnpm test` |
| 单个测试文件 | `node node_modules/vitest/vitest.mjs run --configLoader runner test/xxx.test.ts` |
| 构建并启动 | `pnpm build && pnpm start`；改了代码要重新构建，`dist/` 不会自动更新 |
| 生成班级索引 | `pnpm class:index`，读 `data/class.json` |
| 更新内置的下载线路清单 | `pnpm lines:update`，发版前跑，见[自动发布](./CD.md#1-怎么发版) |
| 依赖漏洞审计 | `pnpm check:audit`、`pnpm check:audit:web`，处理办法见[安全与依赖审计](./SECURITY.md) |

`pnpm dev` 第一次启动时会把 `menuFirstPush` 导入为 `memory`，所以每次重启后首次私信都会再推一次菜单（ADR-0066）。

`pnpm` 因为锁文件或目录权限失败时，直接用 Node 运行：

```bash
node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit
node node_modules/typescript/bin/tsc -p tsconfig.test.json
node node_modules/vitest/vitest.mjs run --configLoader runner
```

### 管理后台网页

网页在 `web/`，有自己的一套依赖，根目录的 `pnpm install` 不会安装它。

| 目的 | 命令 |
|---|---|
| 安装依赖（第一次） | `pnpm web:install` |
| 本地开发 | `pnpm web:dev`，打开 `http://127.0.0.1:5173`；接口转发到 `ADMIN_API_PROXY`，默认 `127.0.0.1:8787` |
| 类型检查 | `pnpm web:typecheck` |
| 组件测试 | `pnpm web:test` |
| 构建 | `pnpm web:build`，产物在 `web/dist` |

不要删 `web/pnpm-workspace.yaml`。它允许 `esbuild` 执行安装脚本，删掉后安装会报 `ERR_PNPM_IGNORED_BUILDS`。

### 新增或修改配置项

配置分两类，区别见[配置说明](./CONFIGURATION.md)。

**核心项**（密钥、进程与网络、日志、路径）放在 `.env`。新增或改名时，`.env.example`、自己的 `.env` 和服务器上的 `.env` 要一起改，否则程序会悄悄用默认值。`.env.example` 会进 Git，只放占位符。

**热改项**不进任何 `.env`，只改代码。`test/hotSettings.test.ts` 会检查有没有漏：

1. 在 `src/kernel/config.ts` 加 `DEFAULT_<名字>` 和 `Settings` 字段；
2. 在 `src/modules/settings/settingDefinitions.ts` 把它加进 `HOT_SETTING_KEYS` 和 `SETTING_DEFINITIONS`；
3. 用到时再读取，写成 `() => platform.get("<名字>")`，这样改完立即生效。

检查 `.env` 有没有漏项，只比较名字，不显示值：

```bash
names() { grep -ohE '^[A-Za-z_][A-Za-z0-9_]*=' "$1" | tr -d '=' | sort -u; }
comm -23 <(names .env.example) <(names .env)   # 模板里有、自己没有
comm -13 <(names .env.example) <(names .env)   # 自己有、模板里没有
```

## 2. 目录结构

分层与模块边界见[架构设计](./ARCHITECTURE.md)，依赖方向由 `test/architecture.test.ts` 检查。

```text
src/
├── kernel/       事件、日志、配置、枚举、模块健康、定时器（不依赖任何业务）
├── infra/qq/     官方 API 客户端、网关、事件映射
├── infra/db/     schema、迁移、方言适配、写队列
├── infra/download/ 下载线路清单、测速挑线路、核对内容
├── bot/          模块契约、指令 / 回调路由、卡片、富消息
├── modules/      业务功能，一个功能一个目录
├── adminApi/     管理 API
├── app/          装配：`services.ts` 建服务图、`modules.ts` 列模块、`runtime.ts` 接起来；`boot/` 是启动、周期任务、网关与重启流程
└── main.ts       进程入口：只写启动顺序
web/              管理后台网页（Vite + Vue 3 + TypeScript）
test/             commands/ 放指令测试，helpers/ 放共享夹具与替身
```

`web/src/` 里：接口按业务放在 `api/admin/`，长页面的区块放在 `views/<页面>/`，共用逻辑放在 `composables/`。
样式用 Tailwind 3 加 `styles.css` 里的变量，两种外观和深浅色共用一份页面代码（ADR-0078）。

## 3. 常见改动

### 给已有功能加一条指令

1. 在 `modules/<功能>/` 的 `*Commands.ts` 写处理函数，返回 `CommandResult`（优先自带卡片）；
2. 在同目录 `index.ts` 的 `commands` 里加一条声明：名字与别名、标题、`health`（依赖哪个功能域）、
   `binding`（缺省要求发起人与群都已绑定）；
3. 需要按钮回调就在 `callbacks.ts` 加一项，**处理函数里要重新校验权限**。

不需要改路由、门面、标题表或闸门表。

### 需要一个新依赖

在本模块的 `context.ts` 里加字段。`app/appContext.ts` 会自动带上它，`app/runtime.ts` 没有提供时类型检查会报错。
如果提供者排在本模块**后面**，就在本模块声明一个最小接口（例如 `join/context.ts` 的 `JoinRequestNotifier`），不要反向引用。

### 新增一个功能模块

1. 建 `modules/<功能>/`，写 `context.ts` 与 `index.ts`；
2. 在 `app/modules.ts` 加一行、`app/appContext.ts` 并入它的上下文；
3. 在 `test/architecture.test.ts` 的 `MODULE_ORDER` 里放到合适位置，并更新[架构设计](./ARCHITECTURE.md)的模块表；
4. 有启动加载时，在 `app/healthModules.ts` 登记，失败只降级自己。

### 文件大小

单个文件超过约 500 行就按子主题拆开，纯函数与类型先拆出去；推送统一走 `modules/notifications/pushService.ts`。

## 4. 测试

- 指令测试按业务放在 `test/commands/*.test.ts`，单个文件不超过 400 行。
- 共享夹具和替身放在 `test/helpers/`，例如 `commandHarness.ts`、`canvasStub.ts`。
- 每个用例开始前，`commandHarness.ts` 会重新装配一套服务。测试里直接引入就能用，不要给它们赋值：

  ```ts
  import { service, api, withShortCodes } from "../helpers/commandHarness.js";
  ```

网页的测试分两层：

- **组件测试**（`pnpm web:test`）：真的渲染页面，只在 `fetch` 处造假数据，用来发现接口形状和页面对不上。
- **源码检查**（`test/webScaffold.test.ts`，随 `pnpm test` 跑）：确认每个页面仍调用该调的接口、保留必要的文字。只跑网页测试不会发现这类失败。

## 5. 卡片与交互规范

- 所有指令输出（含错误、用法提示）都必须是卡片：见 [CARD-STANDARD.md](./CARD-STANDARD.md)；
- 导航 / 查看 / 翻页 / 开关 / 枚举用**回调按钮**（`cb:<namespace>:<action>[:args]`），
  需要参数或不可逆的动作用**指令按钮**；回调处理函数必须自己再校验一次权限；
- 排版硬约束：一行按钮文字合计 ≤12 字、单个 ≤10 字、整盘 ≤5 行；
- 平台没有「更新原卡片」接口：回调后只能主动发新卡，旧卡留在聊天记录；
- 群里要 @ 到人用 Markdown 卡片里的 `<@!openid>`（真机验证有效）；@全体成员 一律走 `EveryoneMentionService`，不要自己拼标签（ADR-0092）。

## 6. 批量搬代码时的注意事项

用脚本拆大文件时容易出的问题：

1. **参数解析要兼容单行签名**。先取出括号里的内容再拆参数，不要只按行首匹配。
2. **不要整块追加 import**，重复的名字会编译失败。只补缺的，并重新计算相对路径。
3. **不要用单独一行的 `}` 判断函数结束**，模板字符串里也可能有。用下一个函数的开头当边界，并核对行数。
4. **删多个区间前先排序合并**，逐个删会让后面的行号错位。
5. **不要顺手导出只在本文件用的东西**。
6. **判断某个名字有没有被用到时，先去掉展开运算符**，否则 `...formatRules(x)` 会被当成属性访问而漏掉。
7. **一次只搬一块**，搬完马上做类型检查，出问题就回退，不提交半成品。
8. **不要用 PowerShell 的管道判断换行符**，它会把输出改成 CRLF。用 `git add --renormalize <文件>` 看有没有差异。

## 7. 提交前

- 跑完[贡献指南](../CONTRIBUTING.md#提交前检查)里的检查。CI 在什么时候跑，见 [CD.md](./CD.md) 的「CI/CD 触发策略」。
- 加依赖后，用 `npx pnpm@11 install --frozen-lockfile` 确认能装。CI 用 pnpm 11，会拒绝发布不到一天的版本。
- 隐私检查 `test/privacyGuard.test.ts` 会拦下真实的 QQ号、群号和官方 ID，占位值见[文档规范](./STYLE.md#7-示例与隐私)。想连自己的号码一起查，运行时设置 `PRIVACY_GUARD_IDS=<号码1>,<号码2>`，不用写进仓库。

## 8. 文档地图

每份文档管什么、什么时候要改，见[文档索引](./README.md)；写法见[文档规范](./STYLE.md)。
