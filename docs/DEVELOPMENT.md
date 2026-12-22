# 开发指南

面向要改这个仓库的人：怎么跑、代码怎么分层、新指令加在哪、测试怎么写、提交前要过什么。

## 1. 环境与常用命令

| 目的 | 命令 |
|---|---|
| 本地开发 | `pnpm dev`（`tsx watch`，读 `.env`；会把 `menuFirstPush=memory` 作为**第一次导入**的来源，见 ADR-0066） |
| 类型检查 | `pnpm typecheck` |
| 全量测试 | `pnpm test` |
| 单文件测试 | `node node_modules/vitest/vitest.mjs run --configLoader runner test/xxx.test.ts` |
| 构建 + 启动 | `pnpm build && pnpm start`（`dist/` 不会自动更新） |
| 班级索引 | `pnpm class:index`（读 `data/class.json`，输出 JSON + SQLite） |
| 依赖漏洞审计 | `pnpm check:audit`、`pnpm check:audit:web`（`pnpm audit --audit-level=high`；每周 CI 也自动跑，处置流程见 [SECURITY.md](./SECURITY.md)） |
| 管理后台网页（首次） | `pnpm web:install`（只装 `web/` 自己那套依赖，根 `pnpm install` 不受影响） |
| 管理后台网页开发 | `pnpm web:dev`（默认 http://127.0.0.1:5173，`/api`、`/auth`、`/healthz` 代理到 `ADMIN_API_PROXY`，默认 127.0.0.1:8787） |
| 管理后台网页检查 / 构建 | `pnpm web:typecheck`（`vue-tsc`）、`pnpm web:build`（类型检查 + `vite build`，产物 `web/dist`，**不进 `dist/`**） |
| 管理后台网页组件测试 | `pnpm web:test`（`web/` 自己的 vitest：jsdom + `@vue/test-utils`，跑 `web/src/**/*.spec.ts`） |

> 前端是**独立的一套依赖**：根 `pnpm install` 不装 Vue / Vite，`pnpm web:*` 都走 `pnpm --dir web`。
> `web/pnpm-workspace.yaml` 是 pnpm 的**构建脚本白名单**（只放行 `esbuild`）——
> 删掉它 `pnpm web:install` 会以 `ERR_PNPM_IGNORED_BUILDS` 失败。
> **CI 与 CD 都会构建前端**（`pnpm --dir web install` + `pnpm web:test` + `pnpm web:build`）：
> CI 用来尽早发现前端坏了，CD 是把它跟后端产物一起发布（`dist-deploy/web/dist`）。
>
> 前端的测试分两层（两条命令各跑一边，互不干扰）：
> - **组件测试**（`pnpm web:test`，在 `web/src/**/*.spec.ts`）：真的把页面挂起来渲染，
>   网络边界只在 `fetch` 造假（`web/src/test/fetch.ts`），所以「服务端形状变了、前端没拆包」
>   这类 bug 能被测出来（`notifyTopics` 就是这么漏的）；
> - **契约守卫**（根 `pnpm test` 里的 `test/webScaffold.test.ts`）：扫源码字符串，钉住
>   「每个页面都调了该调的端点 / 保留了该保留的文案」，防的是整块页面被误删。

> 在受限沙箱/CI 里 `pnpm` 可能因锁文件或 store 权限失败，此时直接用 node 二进制：
> `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`、
> `node node_modules/vitest/vitest.mjs run --configLoader runner`（`--configLoader runner` 用来避开 `spawn EPERM`）。

### 配置改动：核心项三份 `.env` 一起改；热改项只改代码（维护者约定）

| 文件 / 落点 | 角色 | 进 Git？ | 随 CD 上传？ |
|---|---|---|---|
| `src/kernel/config.ts` 的 `DEFAULT_*` + `settingDefinitions.ts` 的 `SETTING_DEFINITIONS` | **热改项**的唯一落点（默认值 + 校验 + 展示） | ✅ | ✅（在 `dist/` 里） |
| `.env.example` | 模板与文档（**只列留在 `.env` 里的核心项** + 末尾注释列出热改项名字） | ✅ | ✅（部署白名单里有它）→ **只放占位符** |
| `.env` | 本地调试实际生效的那份（核心项） | ❌ | ❌ |
| `data/.env` | 线上配置的母本 | ❌（`data/` 整体忽略） | ❌ |

**核心项**（密钥 / 引导 / 进程与网络 / 日志 / 路径，见 ADR-0066）新增或改名时，三份 `.env` 一起改：
只改模板会让本地与线上「查无此项」→ 进程悄悄用代码默认值，现象是「配置改了却没生效」。

**热改项**（保留期 / 周期 / 部署监测 / 定时发言 / 管理后台会话·令牌·限流）**不进任何 `.env`**：
新增一项 = 改三处**代码**，`test/hotSettings.test.ts` 会守着不让漏（漏了的表现是
「配置页里根本没有这一项、`/config` 报未知项」）：

1. `src/kernel/config.ts`：加 `DEFAULT_<名字>` + `Settings` 字段（默认值）；
2. `src/modules/settings/settingDefinitions.ts`：加进 `HOT_SETTING_KEYS` **并且**在 `SETTING_DEFINITIONS` 里
   加定义（`envKey` 只是历史来源键，用于说明「以前在哪配」与迁移）；
3. 用它：服务里保留**取值函数**（`() => platform.get("<名字>")`），在**用的时候**读 ——
   这样 `/config` 改完立即生效、不用重启。

核心项自检（只看键名、不打印值）：

```bash
grep -ohE '^[A-Za-z_][A-Za-z0-9_]*=' .env.example | tr -d '=' | sort -u > /tmp/ex.txt
grep -ohE '^[A-Za-z_][A-Za-z0-9_]*=' .env data/.env | tr -d '=' | sort -u > /tmp/real.txt
comm -23 /tmp/ex.txt /tmp/real.txt   # 模板有、真实配置没有 → 漏改，补上
comm -13 /tmp/ex.txt /tmp/real.txt   # 真实配置有、模板没有：
                                     #   热改项的旧键（0.29.0 之前留下的）可以删掉；
                                     #   核心项则是模板缺说明，补注释
```

> 从 0.29.0 之前升级时，旧 `.env` 里的热改项会在第一次启动时自动导入一次，之后可以删掉，见
> [OPERATIONS.md](./OPERATIONS.md) 的「配置搬家」。`data/.env` 是维护者放线上配置的地方，外部贡献者没有这个文件，忽略即可。

## 2. 目录结构

分层与模块边界见 [ARCHITECTURE.md](./ARCHITECTURE.md)。依赖方向由 `test/architecture.test.ts` 检查。

```text
src/
├── kernel/       事件、日志、配置、枚举、模块健康、定时器（不依赖任何业务）
├── infra/qq/     官方 API 客户端、网关、事件映射
├── infra/db/     schema、迁移、方言适配、写队列
├── bot/          模块契约、指令 / 回调路由、卡片、富消息
├── modules/      业务功能，一个功能一个目录
├── adminApi/     管理 API
├── app/          装配：`services.ts` 建服务图、`modules.ts` 列模块、`runtime.ts` 接起来；`boot/` 是启动、周期任务、网关与重启流程
└── main.ts       进程入口：只写启动顺序
web/              管理后台（Vite + Vue 3 + TS，独立依赖，见 docs/ADMIN-API.md）：接口按业务域在 `src/api/admin/`，长页面的区块在 `src/views/<页面>/`，样式是 Tailwind 3 + `src/styles.css` 的变量（两种外观 × 明暗，见 ADR-0078），共用逻辑在 `src/composables/`
test/             commands/ 指令层用例；helpers/ 共享夹具与替身
```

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
3. 在 `test/architecture.test.ts` 的 `MODULE_ORDER` 里放到合适位置，并更新 ARCHITECTURE.md 的模块表；
4. 有启动加载时，在 `app/healthModules.ts` 登记，失败只降级自己。

### 文件大小

单个文件超过约 500 行就按子主题拆开，纯函数与类型先拆出去；推送统一走 `modules/notifications/pushService.ts`。

## 4. 测试：按域分文件 + 共享夹具

- 指令层用例放 `test/commands/*.test.ts`（按域分文件，单文件控制在 400 行内）；
- 共享装配放 `test/helpers/`。`commandHarness.ts` 用**活绑定**模式：

  ```ts
  // test/helpers/commandHarness.ts
  import { beforeEach } from "vitest";
  export let service: CommandService;
  beforeEach(() => {
    service = new CommandService({ ... });
  });
  ```

  测试文件只需 `import { service, api, withShortCodes } from "../helpers/commandHarness.js";`
  即可读到每次用例前重新装配的夹具——**测试体不用改**，多文件共享同一套装配逻辑。
  （`export let` 的绑定是活的，赋值只发生在 helper 内部；测试里不要给 import 的夹具赋值。）
- 替身（如 `canvasStub.ts`、`fakeActivityNotificationRepository.ts`）同样放 `test/helpers/`。

## 5. 卡片与交互规范

- 所有指令输出（含错误、用法提示）都必须是卡片：见 [CARD-STANDARD.md](./CARD-STANDARD.md)；
- 导航 / 查看 / 翻页 / 开关 / 枚举用**回调按钮**（`cb:<namespace>:<action>[:args]`），
  需要参数或不可逆的动作用**指令按钮**；回调处理函数必须自己再校验一次权限；
- 排版硬约束：一行按钮文字合计 ≤12 字、单个 ≤10 字、整盘 ≤5 行；
- 平台**没有**「更新原卡片」接口：回调后只能主动发新卡，旧卡留在聊天记录；
- 群里要 @ 到人用 Markdown 卡片里的 `<@!openid>`（真机验证有效）；@全体成员 一律走 `EveryoneMentionService`，不要自己拼标签（ADR-0092）。

## 6. 用脚本批量搬运时的注意事项（踩过的坑）

拆大文件时用「脚本按区间剪切 + 改名 + 生成包装」很快，但这些都是实际踩过的坑：

1. **参数名解析要兼容单行签名**：签名可能是单行（`public testCard(a: X, b: Y): T {`），
   只按「行首 `name:`」匹配会拿到 0 个参数，生成 `fn(ctx, )` 这种坏包装；
   正确做法是先取括号内文本 `\(([^)]*)\)` 再拆参数；首参是对象类型（`fn(input: {`）时，`ctx` 要换行插在 `(` 之后。
2. **不要往目标模块追加整块 import**：重复绑定同名符号会直接编译失败（`Duplicate identifier`）。只补缺失的名字；
   跨目录搬运时相对路径要重算（`./commands/x.js` → `./x.js`），**裸包名**（`"vitest"`）不要跟着 rebase。
3. **切函数块不要用「行内容等于 `}`」**：模板字符串里可能出现单独一行的 `}`，会把函数截断并静默丢行。
   用「下一个函数声明 / 下一个函数注释起点」作为边界，并断言覆盖行数。
4. **删区间要先合并**：相邻领域常共享分隔空行，逐个 splice 会越删一行；按原始行号排序合并后再删。
5. **别把只在当前文件内用的东西顺手 export**：跨模块 import 会把模块表面撑大；搬完可以反向检查一遍。
6. **判断「某名字是否被用到」要先把展开运算符抹平**：`...formatRules(x)` / `[...PROFILE_ENTRY_YEARS]` 里的
   `...` 会让「前面是 `.` 就当成属性访问」的负向前瞻失效，于是漏 import、漏报；
   先 `text.replace(/\.\.\./g, " ")` 再匹配（这个坑在死代码清理与拆服务时各踩过一次）。
7. **一次只搬一个领域**，搬完立刻 `tsc --noEmit`；任何异常直接 `git checkout -- <文件>` 回滚，
   **绝不提交半成品**（顺序：先 tsc → 再跑全量测试 → 最后提交）。
8. **别用 PowerShell 管道/重定向来判断行尾**：Windows PowerShell 会把管道与 `>` 的输出重新写成 CRLF，
   于是 `git show HEAD:文件 | ...`、`... > tmp.txt` 量出来的 CR 数是假的（曾据此误报某个文件是 CRLF）。
   要判断仓库里的真实行尾，用 `git add --renormalize <文件>` 看有没有暂存差异（无差异 = 仓库里已是 LF），
   或直接用 Node 读文件字节。

## 7. 测试与提交

- 提交前跑：`tsc --noEmit` + 全量 `vitest` + `test/privacyGuard.test.ts`（禁止真实 QQ号/群号/openid，
  示例只用 `10001` / `654321` / `0123456789ABCDEF0123456789ABCDEF` 这类占位值）；
- 提交信息用中文 Conventional Commits（`feat(...)`、`fix(...)`、`refactor(...)`、`docs:`），**代码与文档分开提交**；
- 改动走 Pull Request：从最新的 `main` 切分支，本地全部检查通过后合并。改了 `web/` 还要跑
  `pnpm web:typecheck`、`pnpm web:test`、`pnpm web:build`；CI 的触发规则见 [CD.md](./CD.md) 的
  「CI/CD 触发策略」；
- 加依赖时注意：CI 用 pnpm 11，会拒绝发布不到一天的版本。先在本地跑
  `npx pnpm@11 install --frozen-lockfile` 确认能装；
- 隐私守卫还能检查你自己的真实号码：运行时设置 `PRIVACY_GUARD_IDS=<号码1>,<号码2>`，
  仓库里出现任何一个都会失败，号码本身不用写进仓库；
- 版本与变更记录见 [CHANGELOG.md](../CHANGELOG.md)（Keep a Changelog + SemVer），待办见 [TODO.md](../TODO.md)。

## 8. 文档地图

改代码时该更新哪份文档：

| 文档 | 什么时候改 |
|---|---|
| [README.md](../README.md) | 项目定位、技术栈、目标/非目标、权限模型发生变化（保持 ≤250 行，细节放 docs/） |
| [COMMANDS.md](./COMMANDS.md) | 指令用法、按钮语义、示例输出变化 |
| [OPERATIONS.md](./OPERATIONS.md) | 部署方式、启动参数、运营流程示例变化 |
| [CONFIGURATION.md](./CONFIGURATION.md) | 新增 / 修改配置项：**核心项**同时更新 `.env.example`；**热改项**更新「系统配置（热改项，`/config`）」那张表与 `SETTING_DEFINITIONS` |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 分层、目录、组件职责变化 |
| [DECISIONS.md](./DECISIONS.md) | 做了需要留痕的技术取舍（追加 ADR，不修改历史条目） |
| [CARD-STANDARD.md](./CARD-STANDARD.md) | 卡片交互规范变化 |
| [ACCEPTANCE.md](./ACCEPTANCE.md) | 新增需要真机验收的交互 |
| [REAL-MACHINE-RUN.md](./REAL-MACHINE-RUN.md) / [REAL-MACHINE-CHECKLIST.md](./REAL-MACHINE-CHECKLIST.md) | 新增必须在真实环境确认的 R 编号条目 |
| [SECURITY.md](./SECURITY.md) | 审计频率 / 处置流程 / 依赖升级口径 / 安全例外变化 |
| [ADMIN-API.md](./ADMIN-API.md) | 管理 API 的端点、权限、认证方式变化 |
| [ADMIN-BACKEND.md](./ADMIN-BACKEND.md) | 后台增减页面，或某个功能是否放进后台有变化 |
| [CD.md](./CD.md) | 工作流、部署包内容、发布与回滚步骤变化 |
| [DATA-COMPLIANCE.md](./DATA-COMPLIANCE.md) | 保留期、删除与导出、PIPIA 口径变化 |
| [ROADMAP.md](./ROADMAP.md) / [TODO.md](../TODO.md) | 计划与已知限制变化 |
