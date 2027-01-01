# 关键决策（Decisions / ADR）

本文件记录关键技术决策。新增决策请使用 ADR 格式追加。

> 架构总览见 [ARCHITECTURE.md](./ARCHITECTURE.md)。

## 目录

- ADR-0001：仅使用 QQ 官方开放平台 API
- ADR-0002：Node.js + TypeScript + 自研轻量核心
- ADR-0003：数据库选型
- ADR-0004：事件接入与官方 REST 调用分层
- ADR-0005：默认不保存消息原文
- ADR-0006：项目名使用 `qq-group-ops`
- ADR-0007：活动报名与信息导出作为独立运营能力
- ADR-0008：使用 Apache-2.0 许可证
- ADR-0009：从 Python 重置为 Node.js / TypeScript
- ADR-0010：移除 Phase 0 CLI，改为 `/test` 指令
- ADR-0011：结构化日志与接口调试包装
- ADR-0012：权限自助查询与超管运行时配置
- ADR-0014：权限配置使用官方 userId
- ADR-0015：指令支持私信
- ADR-0016：全量消息模式诊断
- ADR-0017：维护 OpenID ↔ QQ号/群号映射
- ADR-0018：强制绑定 QQ 号和群号后才能使用
- ADR-0019：`/help` 只显示有权限执行的命令
- ADR-0013：支持群聊非 @ 指令识别
- ADR-0020：绑定关系持久化到 PostgreSQL
- ADR-0021：全部状态写穿透持久化
- ADR-0022：默认数据库使用 SQLite
- ADR-0023：限流防护与 access token / 网关地址缓存
- ADR-0024：打通审批闭环与群配置驱动的审核
- ADR-0025：按官方文档核对禁言 / 踢人 / 入群审批请求体
- ADR-0026：数据保留清理真正生效
- ADR-0027：被动回复配额与事件处理容错
- ADR-0028：全局规则使用 `__default__` 行复用群配置存储
- ADR-0029：权限分为全局超管与本群超管，且不做 QQ 角色自动映射
- ADR-0030：官方调用域名迁移到 api.bot.qq.com
- ADR-0031：群扩展配置使用 `group_settings` 键值表，而不是给 `group_configs` 加列
- ADR-0032：入群审核从「自动通过开关」升级为规则 + 决策模式
- ADR-0033：不实现「入群后自动修改群昵称」（官方无该接口）
- ADR-0034：入群申请推送用「Markdown + 指令按钮」，订阅粒度到群，接收人按审批权限过滤
- ADR-0035：规则配置必须全部可持久化，并由测试守住这条不变量
- ADR-0036：用随机 Base62 短码替代系统 id 展示，`/whois` 是唯一还原入口
- ADR-0037：个人资料、活动模块与关键词豁免
- ADR-0038：班级数据一次加工成 JSON + SQLite，别名表全局且仅超管可维护
- ADR-0039：短码去小写、`/whois` 结果只走私信、年级统一两位、仓库不出现真实标识
- ADR-0040：活动卡片改回调驱动 + 按群订阅推送（§B2）
- ADR-0040 补充：统计图片 / 富媒体上传 / CSV 导出（§B3）
- ADR-0040 补充：群内静默 + 多群绑定 + 满员广播（§B4）
- ADR-0041：规则菜单重构 + 字段级继承 / 恢复（§C）
- ADR-0042：黑名单双层作用域 + 处罚/申诉短码记录 + 处罚通知独立订阅频道（§A5 / §B7 / §B8）
- ADR-0043：申诉入口用「群内按钮 + 私信指令」双通道，且按钮不直接建单
- ADR-0044：不做「活动签到统计」（C4 取消）
- ADR-0045：`@全体` 能力边界与群内 @全体 的短路处理（§B3）
- ADR-0046：群内处罚卡去规则/去原文，原文改为可选短期落库（§B7 / §B8）
- ADR-0047：申诉派发「管理员全通知 + 审核员轮单」，并补齐处理闭环（§B8）
- ADR-0048：违规处理改为五选多选（`punishActions`），拉黑不连坐踢出（§B2）
- ADR-0049：Webhook 事件通道（`EVENT_MODE`，Fastify + Ed25519 验签）（§D5）
- ADR-0050：权限等级数值化，并拆成「群内 / 平台」两轴（§H1 / §H2）
- ADR-0051：通知中心——话题订阅、全局门槛、退订墓碑、仅群内迎新（§H3–§H6）
- ADR-0052：统一计时任务（一个扫描周期）+ 发现新版本自动重启
- ADR-0053：老格式数据用一次性 `/migrate` 转换，主体代码不再兼容
- ADR-0054：官方字段上限由 `cardTemplate` 统一裁剪兜底（整条 payload 会被判非法）
- ADR-0055：部署监测以「构建指纹」判定是否真的换了代码（版本号只用于文案）
- ADR-0056：管理后台「展示层」与「配置页」的口径
- ADR-0057：CD 两段上传——`package.json` 作为「传完」标记最后落地
- ADR-0058：管理后台写操作与指令层**同源**，风险动作先「看得清」再做
- ADR-0059：统计报表只用**已有记录**做聚合，不新增埋点
- ADR-0060：权限授予 / 撤销只在超管面做，并且不许「自我降权」
- ADR-0061：受理过重启的目标版本不再排第二轮（自动 / 手动重启共用一份「已受理」记忆）
- ADR-0062：机器人定时发言——默认关闭、每群群管 130 自治、cron 5 段、「错过不补发」
- ADR-0063：发送按 **at-most-once** 处理——结果未知就不重试（宁可少一条，不要重复两条）
- ADR-0064：同一个应用目录只允许一份机器人进程（启动时抢单实例锁）
- ADR-0065：部署形态改成「单文件产物包 + 机器人自解」，提醒与自动重启解耦
- ADR-0066：`.env` 只留核心项 —— 能搬的全搬进系统配置，老值一次性导入
- ADR-0067：CI/CD 触发次数收敛 —— 不重复测，而不是少测
- ADR-0068：群里只有「@机器人」与 `/指令` 会被响应；一条消息最多一张卡
- ADR-0069：自检（`--check`）全程只读 —— 补超管默认订阅挪出自检路径
- ADR-0070：`/stop` 临时停机 / 静默 —— 突发 bug 时的「先摁住」开关
- ADR-0071：SQLite 备份改成 `VACUUM INTO` 单文件原子快照
- ADR-0072：全局规则的「已覆盖」= 显式配过的字段（持久化只落显式项）
- ADR-0073：包安装器的替换根必须显式（「报成功却没换产物」的事故）
- ADR-0074：群内响应门槛 = 本群审核员（120）起，成员消息「只审不回」

---

## ADR-0001：仅使用 QQ 官方开放平台 API

- 状态：已采纳
- 背景：项目需要群管理、审核和长期维护。
- 决策：只使用 QQ 官方开放平台 API 和官方 SDK/适配器。
- 理由：合规性、稳定性、账号安全、长期可维护性。
- 影响：部分能力受官方接口限制；官方能力必须先验证。
- 备选：个人号协议端（已明确排除）。

## ADR-0002：Node.js + TypeScript + 自研轻量核心

- 状态：已采纳
- 背景：需要事件接入、自定义审核流程和未来 Web 管理后台。
- 决策：使用 Node.js 20.11+、TypeScript、pnpm、Vitest、自研轻量核心。
- 理由：TypeScript 类型安全，Node.js 生态活跃；自研核心便于测试和长期维护。
- 影响：官方 WebSocket/Webhook 网关需要自行实现或后续接入合适的 Node.js 适配器。
- 备选：Koishi、Zhin.js 等 Node.js 机器人框架。

## ADR-0003：数据库选型

- 状态：已采纳（ADR-0022 修订）
- 背景：需要保存多群配置、审核记录、操作日志和统计。
- 决策：默认使用 SQLite（单文件，零配置）；数据量大或多实例部署时切换 PostgreSQL 16。
- 理由：默认零依赖即可跑起来；PostgreSQL 提供事务、JSON、索引和成熟生态。
- 影响：两种数据库共用同一套仓储 SQL（见 ADR-0022）；切换数据库不会自动迁移历史数据。

## ADR-0004：事件接入与官方 REST 调用分层

- 状态：已采纳
- 背景：官方事件接入和群管理 REST 接口需要分开处理。
- 决策：官方 REST 调用放在 `src/adapters/qqOfficial.ts`；事件网关后续单独实现。
- 理由：职责清晰，便于测试替换和错误处理。
- 影响：需要维护鉴权、重试、频率限制和错误码映射。

## ADR-0005：默认不保存消息原文

- 状态：已采纳
- 背景：群聊消息可能包含个人信息甚至敏感个人信息。
- 决策：默认 `RAW_MESSAGE_RETENTION_DAYS=0`；需要时短期保存并自动删除。
- 理由：数据最小化，降低合规和安全风险。
- 影响：原文追溯能力受限；审计日志只保留结构化信息。

## ADR-0006：项目名使用 `qq-group-ops`

- 状态：已采纳
- 背景：需要一个清晰的开源项目名，覆盖群管理、审核、活动报名和信息导出。
- 决策：仓库名使用 `qq-group-ops`，npm 包名使用 `qq-group-ops`。
- 理由：名称直观、简短，适合作为 QQ 群管理与运营平台。
- 影响：对外文档、包名和部署配置均使用该名称。

## ADR-0007：活动报名与信息导出作为独立运营能力

- 状态：已采纳
- 背景：项目最终还要服务于活动报名和信息导出需求。
- 决策：活动报名与导出逻辑独立于群管和审核服务，共享用户/群标识但单独授权。
- 理由：活动数据和导出属于高风险操作，权限、审计和合规要求不同。
- 影响：需要额外权限控制、数据脱敏、导出审计和保留期限管理；官方 API 若不提供群成员列表，活动报名改为“用户主动报名”模式。

## ADR-0008：使用 Apache-2.0 许可证

- 状态：已采纳
- 背景：项目需要明确的开源许可证，允许商业使用、修改和再分发。
- 决策：使用 Apache License 2.0。
- 理由：Apache-2.0 提供明确的专利授权、免责条款和再分发条件，适合开源基础设施项目。
- 影响：贡献者默认同意以 Apache-2.0 发布贡献；第三方使用时需保留许可证和版权声明。

## ADR-0009：从 Python 重置为 Node.js / TypeScript

- 状态：已采纳
- 背景：项目决定统一使用 Node.js 生态。
- 决策：移除 Python 实现，使用 Node.js + TypeScript + pnpm + Vitest 重写核心服务。
- 理由：统一技术栈，便于长期维护和与 Node.js 生态集成。
- 影响：Python 版本的提交仍保留在 Git 历史中；当前 `main` 分支以 Node.js 版本为准。

## ADR-0010：移除 Phase 0 CLI，改为 `/test` 指令

- 状态：已采纳
- 背景：Phase 0 CLI 需要额外的 group_openid 配置，且不能在真实 QQ 会话中直接验证消息链路。
- 决策：删除 Phase 0 CLI、警告和专属文档；在机器人内置 `/test` 自检指令。
- 理由：`/test` 直接在真实 QQ 群中验证机器人响应、权限和消息链路，流程更自然。
- 影响：不再需要 `QQ_BOT_TEST_GROUP_ID` 和 `PHASE0_SEND_TEST_MESSAGE` 环境变量；`docs/PHASE-0-VERIFICATION.md` 已删除。

## ADR-0011：结构化日志与接口调试包装

- 状态：已采纳
- 背景：需要完整 debug 日志，并覆盖所有已实现接口。
- 决策：实现可复用 Logger 组件，支持控制台和文件传输；通过 instrumentation 代理为官方 API、HTTP、数据库、事件网关统一记录调试信息。
- 理由：模块化、低侵入、组件复用，避免在每个方法里重复手写日志。
- 影响：`pnpm dev` 默认使用 `debug` 级别并写入 `logs/qq-group-ops.log`；控制台支持 `LOG_COLOR=auto/always/never` 彩色策略；token、secret、消息原文等敏感信息不写入日志。

## ADR-0012：权限自助查询与超管运行时配置

- 状态：已采纳
- 背景：用户需要查询自己的权限，超级管理员需要动态调整管理员和审核员。
- 决策：`PermissionService` 改为运行时可变；新增 `/myperm` 查询指令和 `/perm` 超管配置指令；`ADMIN_USER_IDS` 作为初始超级管理员种子。
- 理由：不依赖数据库即可完成权限管理和验证；结构清晰，便于后续接入 PostgreSQL 仓储。
- 影响：未配置数据库时权限变更保存在内存中，进程重启后恢复为 `ADMIN_USER_IDS`；配置数据库后由 ADR-0021 持久化。

## ADR-0014：权限配置使用官方 userId

- 状态：已采纳
- 背景：官方事件中的用户标识是 OpenID / member_openid，不是 QQ 号。
- 决策：`ADMIN_USER_IDS` 作为主配置，`ADMIN_QQ_IDS` 作为兼容别名；用户通过 `/bind qq <QQ号>` 建立 QQ 号与 userId 的映射。
- 理由：避免用户误填 QQ 号；绑定后可以直接用 QQ 号配置权限。
- 影响：配置模板和文档改用 `ADMIN_USER_IDS`；旧变量仍可读取。

## ADR-0015：指令支持私信

- 状态：已采纳
- 背景：用户希望能在私聊中使用机器人指令。
- 决策：事件映射支持 `C2C_MESSAGE_CREATE`；`EventRouter` 支持 `private_message`；命令回复通过 `sendPrivateMessage` 发送；群管理指令在私信中需要提供 `group_openid` 或已绑定群号。
- 理由：私信适合自助绑定、权限查询和超管配置；群管理操作仍明确绑定到具体群。
- 影响：新增 `POST /v2/users/{user_openid}/messages` 调用；私信回复使用被动消息 `msg_id`。

## ADR-0016：全量消息模式诊断

- 状态：已采纳
- 背景：用户反馈群内非 @ 消息没有响应，但代码侧无法直接影响官方“接收所有消息”开关。
- 决策：监听 `GROUP_MSG_RECEIVE` / `GROUP_MSG_REJECT`，在 `GroupMessageModeRegistry` 中记录每个群的全量消息模式，并在 `/status` 中显示。
- 理由：帮助用户快速区分“平台未开启”和“代码未处理”两类问题。
- 影响：`/status` 增加 `全量消息模式：all | at_only | unknown`。

## ADR-0017：维护 OpenID ↔ QQ号/群号映射

- 状态：已采纳
- 背景：官方事件只提供加密 OpenID，无法直接从 QQ 号或群号换算。
- 决策：新增 `IdentityMapService`，并提供 `/bind` 系列指令维护映射；权限和群管理命令在接收参数时自动解析 QQ号/群号。
- 理由：管理员可以继续用熟悉的 QQ号/群号操作，同时底层仍使用官方 OpenID 调用 API。
- 影响：映射默认只保存在内存中；配置 `DATABASE_URL` 后由 ADR-0020 提供 PostgreSQL 持久化。

## ADR-0018：强制绑定 QQ 号和群号后才能使用

- 状态：已采纳
- 背景：需要确保命令参数能稳定解析到官方 OpenID，并避免匿名使用管理能力。
- 决策：除 `/help`、`/bind` 外，用户必须绑定 QQ 号，群聊必须绑定群号；私信群管理命令要求目标群已绑定。
- 理由：强制绑定可以保证用户和群身份可追踪，QQ号/群号参数可正确解析。
- 影响：首次使用需要先执行 `/bind qq <QQ号>`；群号需要在群内由群管理员执行 `/bind group <群号>` 绑定。

## ADR-0019：`/help` 只显示有权限执行的命令

- 状态：已采纳
- 背景：静态帮助会暴露用户无法执行的命令，容易造成误用和困惑。
- 决策：根据用户绑定状态、群绑定状态和权限级别动态生成 `/help` 内容。
- 理由：用户只看到自己能用的命令，降低误操作和权限困惑。
- 影响：未绑定用户只看到绑定相关帮助；未绑定群只看到群绑定帮助；不同权限级别看到不同命令集合。

## ADR-0013：支持群聊非 @ 指令识别

- 状态：已采纳
- 背景：用户希望在群内不 @ 机器人也能识别 `/` 指令。
- 决策：复用 `GROUP_AND_C2C_EVENT` intent，同时处理 `GROUP_AT_MESSAGE_CREATE` 和 `GROUP_MESSAGE_CREATE`；由群管理员在机器人资料页开启“接收所有消息”。
- 理由：官方已提供群消息全量模式，代码侧无需额外协议分支。
- 影响：开启前只有 @ 消息会触发；开启后非 @ 的 `/` 指令也会被识别和处理。

## ADR-0020：绑定关系持久化到 PostgreSQL

- 状态：已采纳
- 背景：`/bind` 维护的 OpenID ↔ QQ号/群号映射原本只存在内存中，进程重启后丢失，用户需要反复重新绑定。
- 决策：新增 `identity_bindings` 表与 `PostgresIdentityBindingRepository`；`IdentityMapService` 改为「内存缓存 + 写穿透」，启动时 `reload()` 载入全部绑定，写入失败时回滚内存并返回错误；`DATABASE_URL` 未配置时退化为纯内存模式并输出警告，已配置但连接失败则启动失败（避免静默降级）。
- 理由：读取路径保持同步，不阻塞事件处理；写路径显式 `await`，保证用户看到“已绑定”时数据确已落库；表结构使用 `(kind, official_id)` 主键和 `(kind, external_id)` 唯一索引，保证一一映射。
- 影响：`AdminCommandService.handle` 变为 `async`；`/bind` 会等待写库完成并反馈明确结果；其余状态由 ADR-0021 统一持久化。

## ADR-0021：全部状态写穿透持久化

- 状态：已采纳
- 背景：除绑定关系外，权限配置、审计日志、入群申请、群配置、全量消息模式、活动报名此前都只存在内存中，重启即丢失。
- 决策：新增统一 `WriteQueue`（顺序写穿透队列），所有持久化服务采用「内存为准 + 写穿透」：
  - 启动时 `runtime.load()` 从数据库全量载入到内存缓存；
  - 同步 API 保持不变（读走内存），写操作同步更新内存并进入 `WriteQueue` 串行落库；
  - `gatewayRunner` 在处理完每个事件、回复用户前 `await runtime.flush()`；进程退出（SIGINT/SIGTERM）前同样 flush；
  - 单个写入失败只记录错误日志并计数，不会中断后续写入；
  - `ADMIN_USER_IDS` 只在数据库中不存在任何超级管理员时作为种子写入，之后以数据库为准。
- 理由：不改变各服务已有的同步 API 与测试边界，同时保证「回复用户前已落库」；`WriteQueue` 是单一可复用组件，所有服务共享同一实例。
- 影响：
  - 新增表：`permission_grants`、`group_message_modes`、`activities`、`activity_registrations`；
  - 新增仓储：`PermissionRepository`、`GroupMessageModeRepository`、`ActivityRepository`，并为审计 / 入群申请 / 群配置仓储补充 `findAll()`；
  - 启动时会把审计、入群申请等数据全量载入内存，超大历史数据需要配合保留策略（见 `DATA-COMPLIANCE.md`）；
  - 具体存储后端由 ADR-0022 决定：默认 SQLite，可切换 PostgreSQL 或纯内存模式。

## ADR-0022：默认数据库使用 SQLite

- 状态：已采纳
- 背景：PostgreSQL 需要额外部署，默认配置下 `pnpm dev` 无法直接启动；QQ 群管理机器人的状态量（绑定、权限、配置、审核记录）通常很小，单文件数据库足够。
- 决策：默认使用 Node.js 24 内置的 `node:sqlite`，数据文件默认 `data/qq-group-ops.db`（`SQLITE_PATH` 可覆盖）；`DATABASE_URL` 以 `postgres://` 开头时切换到 PostgreSQL；`DATABASE_URL=memory` 时使用纯内存模式。
- 理由：零额外依赖、零配置即可持久化；SQLite 同步 API 与写穿透队列天然契合；避免为小规模部署维护数据库服务。
- 实现：仓储 SQL 统一使用 PostgreSQL 风格（`$1` 占位符、`ON CONFLICT ... DO UPDATE`），由 `SqliteQueryable` 负责方言转换：
  - `$n` → `?`（支持同一参数重复出现）；
  - `TIMESTAMPTZ` → `TEXT`、`BOOLEAN` → `INTEGER`、`NOW()` → `CURRENT_TIMESTAMP`、去除 `::type` 显式转换；
  - 绑定参数时把 `boolean` / `Date` / `undefined` 归一化为 SQLite 可接受的值；
  - 读取时把 SQLite 的 0/1 还原为 `boolean`。
- 影响：
  - `engines.node` 提升到 `>=24.0.0`（`node:sqlite` 无需实验开关的最低版本）；Docker 基础镜像改为 `node:24-slim`；
  - `node:sqlite` 通过动态导入加载，在更早的 Node.js 上仍可使用 PostgreSQL / 内存模式；
  - `pg` 只在 PostgreSQL 模式下动态导入；
  - SQLite 是单写入者模型，适合单进程部署；多实例或高并发场景请使用 PostgreSQL。

## ADR-0023：限流防护与 access token / 网关地址缓存

- 状态：已采纳
- 背景：实际运行中出现 `400 接口调用超过频率限制`（`err_code` 100017 / 40023001）。日志显示每次进程启动都会重新请求 `/gateway` 和 access token，而 `tsx watch` 重启会在数秒内连续触发，直接打满官方严格限频的 `/gateway`。
- 决策：
  1. **access token 持久化缓存**：`QQOfficialClient` 优先复用内存 token，其次读取磁盘缓存（`QQ_BOT_CACHE_FILE`，默认 `data/qq-bot-cache.json`），仅在缺失或临近过期（默认提前 60 秒）时才重新获取；并发请求用同一个 in-flight Promise 去重。
  2. **网关地址缓存**：`/gateway` 返回的地址同样缓存到内存与磁盘；重连默认完全不请求 `/gateway`。
  3. **限流识别与冷却**：`QQOfficialAPIError` 解析 `err_code` / `code`（含 `data` 嵌套与字符串形式）与 `retry-after`，覆盖 100017 / 40023001 / 22009 和 HTTP 429；`/gateway` 命中限流后进入固定冷却（默认 60 秒），冷却期内直接失败而不发请求。
  4. **重连退避**：`QQOfficialGateway` 支持自动重连，采用指数退避 + 抖动（1s 起，上限 60s），命中限流时改用长冷却（默认 120s）；只有「从未成功 open 过且连续失败达到阈值」才会丢弃缓存的网关地址，避免抖动引发 `/gateway` 风暴。
  5. **出站消息节流**：`SendThrottle` 把所有消息发送串行化并强制最小间隔（默认 400ms），命中 22009 后按固定冷却重试（默认 5 秒，最多 3 次）。
  6. **401 自动刷新**：服务端返回 401 时，若 token 不是由 `QQ_BOT_TOKEN` 显式指定，则作废缓存并刷新后重试一次。
- 理由：官方 `/gateway` 限频极严格（实测约每个窗口 2 次），重连风暴是不可恢复的死循环；缓存 + 退避 + 冷却能从根上避免。token 有效期约 2 小时，持久化后重启不再重复换取。
- 影响：
  - 新增 `src/core/retry.ts`、`src/adapters/botCache.ts`、`src/adapters/sendThrottle.ts`、`src/adapters/qqOfficialError.ts`；
  - 新增环境变量 `QQ_BOT_CACHE_FILE`（留空 = 仅内存缓存）；缓存文件含 access token，属于机密文件，已加入 `.gitignore`；
  - `QQOfficialClientOptions` 新增 `cacheStore` / `clock` / `tokenRefreshMarginMs` / `rateLimitCooldownMs` / `sendThrottle`；
  - `QQOfficialGateway` 新增 `reconnect` / `random` / `onReconnect` 选项；
  - 配置了 `QQ_BOT_TOKEN` 时以人工配置为准，不自动刷新（需运维自行更新）。

## ADR-0024：打通审批闭环与群配置驱动的审核

- 状态：已采纳
- 背景：阶段 A 排查发现四处「代码已实现但没有接线」：`/approve`、`/reject` 只改本地状态不调用官方审批接口；`JoinRequestSyncService` 从未被实例化；`MessageGuardService` 用空规则引擎导致关键词过滤实际是空转；群规则只能读不能写、审计日志无法查询。
- 决策：
  1. **审批先官方后本地**：新增 `JoinApprovalService`，先调用官方 `approval_join_request`，成功后再更新本地状态与审计；官方失败时本地保持 `pending`，避免「机器人说已通过、群里其实没通过」。
  2. **自动通过**：`autoApproveJoin` 生效，入群事件到达时由 `EventRouter` 调用官方接口自动审批，失败只记日志并留在待审批队列。
  3. **群配置关键词驱动审核**：`MessageGuardService` 按群把 `config.keywords` 转成规则（`RuleEngine.fromKeywords`），与静态规则合并后使用；按群缓存引擎，关键词变化时自动失效。关键词命中默认动作为警告，文案取该群 `warningMessage`。
  4. **`/rules set`**：支持 `keywords|warning|muteDuration|wordFilter|joinAudit|autoApprove|export|enabled`；`GroupConfigStore.setOverride` 改为**合并**局部覆盖，避免设置一个字段把其他字段重置。
  5. **`/audit [数量]`**：审核员及以上可按群查看最近审计记录。
  6. **`/sync`**：审核员及以上可从官方接口补齐待审批申请，按群节流（默认 30 秒），并给出冷却提示。
- 理由：审批闭环是 MVP 的退出条件；关键词过滤是内容审核的核心能力，空转等于没有审核；群配置已经持久化，缺少写入口就无法真正使用。
- 影响：
  - `AdminCommandService` 改为接收 options 对象（参数已达 7 个），并新增 `joinSync` 依赖；
  - 新增 `src/services/joinApproval.ts`，`joinAuditSync.ts` 增加节流与统计；
  - `/help` 对群管理员展示 `/rules set`，对审核员展示 `/audit`、`/sync`；
  - 官方 `approval_join_request` 的请求体仍需在真实群验证（见「待验证的架构风险」）。

## ADR-0025：按官方文档核对禁言 / 踢人 / 入群审批请求体

- 状态：已采纳
- 背景：阶段 B 需要启用此前抛错占位的禁言与踢人能力；同时核对发现阶段 A 实现的入群审批请求体与官方文档不一致（原来发送 `{ approve, reason }`）。
- 决策：以官方 API 文档（`bot.q.qq.com/wiki/develop/api-v2`）为准重写三个接口：
  1. **禁言** `POST /v2/groups/{group_openid}/restrict_chat_setting`
     请求体 `{ members: [{ op, member_openid, mute_expire_at }] }`；`op` 取 `add` / `update` / `del`，`mute_expire_at` 为 RFC3339 到期时间。`durationSeconds <= 0` 时使用 `op=del` + 空字符串立即解除禁言；`mute_expire_at` 由 `clock() + duration` 生成，最长 30 天（超出自动截断）。接口限频 60 QPM，单次最多 20 个成员。
  2. **踢人** `POST /v2/groups/{group_openid}/batch_remove_members`
     请求体 `{ member_openids: [...] }`（可选 `add_to_member_blacklist`）。**该接口仅白名单机器人可用**，未开通时返回错误码 11253，需要在文档中明确提示。
  3. **入群审批** `POST /v2/groups/{group_openid}/approval_join_request/{member_openid}`
     请求体 `{ op: "approve" | "decline", join_request_id?, reject_reason?, add_to_member_blacklist? }`；拒绝理由字段是 `reject_reason` 而不是 `reason`，且 `join_request_id` 应携带（本地用事件里的 `join_request_id`）。
  4. **入群申请列表** `GET .../join_request_list` 返回 `{ list, next_cursor }`，客户端改为自动跟随游标翻页（上限 5 页），并兼容 `{ data }` 与裸数组；申请字段为 `join_request_id` / `member_openid` / `verify_info.verify_message`。
- 理由：官方文档是唯一权威来源；参数名不一致会导致 400，且“审批成功但群里没通过”是最危险的静默失败。
- 影响：
  - `QQOfficialAPI.approveJoinRequest` 的第 4 个参数由 `reason?: string` 改为 `options?: ApproveJoinRequestOptions`（`reason` / `joinRequestId` / `addToMemberBlacklist`）；
  - `muteGroupMember` 与 `removeGroupMember` 不再抛错，消息审核的禁言/踢人动作真正可用；
  - `JoinRequestSyncService` 能解析官方字段，`/sync` 才真正可用（此前字段名不匹配会全部跳过）；
  - `docs/ARCHITECTURE.md` 的风险清单移除已核对项，并新增“踢人需要白名单”的说明。

## ADR-0026：数据保留清理真正生效

- 状态：已采纳
- 背景：`AUDIT_LOG_RETENTION_DAYS` / `RAW_MESSAGE_RETENTION_DAYS` 此前只是读取并打印，从未执行清理；而持久化采用「启动全量载入内存」，不清理会导致内存随历史数据无限增长，合规文档里的保留承诺也无法兑现。
- 决策：新增 `RetentionService`：
  - 启动时执行一次，之后每 24 小时执行一次（可在构造参数中调整）；
  - 审计记录早于 `AUDIT_LOG_RETENTION_DAYS` 的会被删除；
  - **已审批**的入群申请同样按该天数清理，**待审批申请永不清理**，避免丢失待处理请求；
  - 清理同时作用于内存缓存与数据库（内存先行，数据库写入进入 `WriteQueue`）；
  - `AUDIT_LOG_RETENTION_DAYS <= 0` 表示不清理；
  - `RAW_MESSAGE_RETENTION_DAYS` 目前没有可清理的数据——项目默认不保存消息原文，日志中会明确说明。
- 理由：保留策略必须由代码强制执行，否则文档承诺与实现不一致；内存缓存 + 全量载入的模式决定了必须有配套清理。
- 影响：
  - 新增 `src/services/retention.ts`、`AuditLogStore.pruneOlderThan`、`JoinAuditService.pruneReviewedOlderThan`；
  - `AuditRepository` 新增 `deleteOlderThan`，`JoinRequestRepository` 新增 `deleteReviewedOlderThan`；
  - `main.ts` 在启动时执行一次清理并在退出时停止定时器。

## ADR-0027：被动回复配额与事件处理容错

- 状态：已采纳
- 背景：官方对被动回复有硬限制——单聊同一 `msg_id` 最多回复 5 次，群聊被动回复 5 分钟有效，超限会失败（22009）；同时发现 `QQOfficialGateway` 的事件处理器如果抛错，`void this.handleMessage(payload)` 会产生未处理拒绝，回复发送失败（限流、网络抖动）就可能拖垮进程。
- 决策：
  1. 新增 `PassiveReplyQuota`：按 `msg_id` 记录回复次数与首次时间；窗口内超过 5 次或窗口已过期时，`sendGroupMessage` / `sendPrivateMessage` **在发请求前**抛出 `err_code=22009` 的错误，并记录 `passive reply quota exhausted` 日志。缓存上限 1000 条，超出淘汰最旧记录。
  2. 事件处理容错：`QQOfficialGateway` 调用事件处理器时 try/catch，失败只记录日志并触发 `onError`，连接与后续事件不受影响。
  3. 回复发送容错：`gatewayRunner` 的发送逻辑 try/catch，失败只记录日志（含 `rateLimited` 标记），不再向事件处理链抛出异常。
- 理由：被动回复配额是平台硬约束，提前拦截可以避免无效请求打满频控；事件处理器是长驻进程里最容易出现「单点异常导致整个连接不可用」的位置，必须隔离。
- 影响：
  - `QQOfficialClientOptions` 新增 `passiveReplyQuota`（传 `null` 可关闭）；
  - `gatewayRunner` 的回复发送从「直接 await」改为「容错发送」；
  - 新增测试覆盖配额计数/过期/淘汰、客户端第 6 次拒绝、事件处理器抛错不影响连接、回复失败不影响事件。

## ADR-0028：全局规则使用 `__default__` 行复用群配置存储

- 状态：已采纳
- 背景：原先 `GroupConfigStore` 的默认配置只来自构造函数（硬编码 `DEFAULT_CONFIG`），`setOverride` 明确拒绝 `__default__`，因此无法配置「所有群共享的默认规则」——多群部署时每加一个群都要重复配置一遍。
- 决策：把 `__default__` 作为合法的全局作用域，复用现有存储与合并逻辑：
  1. `DEFAULT_GROUP_ID = "__default__"` 成为公开常量，`runtime` 也使用它初始化默认配置；
  2. `setOverride({ groupId: "__default__", ... })` 不再抛错，而是把局部字段合并进**当前全局默认**；
  3. 全局修改持久化为**完整快照**（写全 `group_configs` 的所有列），避免多次局部修改在数据库里互相覆盖；
  4. `load()` 把 `__default__` 行合并回全局默认配置，其余行仍是单群覆盖；
  5. 保留 `builtinConfig`（构造函数/内置默认值），`removeOverride("__default__")` 即恢复内置默认；`builtinDefault` 供 `warning clear` 这类「恢复默认」语义使用；
  6. 指令层：`/rules all` 查看、`/rules set all <字段> <值>` 修改，`all` 的别名为 `global` / `default` / `全局` / `默认`；**仅超级管理员可用**（全局配置影响所有群，属于平台级配置）；
  7. 继承按字段进行：群覆盖了 `keywords` 就用自己的关键词，但仍继承全局的 `autoApprove` 等未覆盖字段；`listOverrides()` 不包含全局行。
- 理由：复用 `group_configs` / `group_keywords` 两张表与既有的写穿透、合并、排序逻辑，零 schema 变更即可获得全局能力；把全局配置放在 `__default__` 行也让备份/迁移与单群配置完全一致。
- 影响：
  - `GroupConfigStore` 新增 `DEFAULT_GROUP_ID`、`builtinDefault`，`default` 改为返回当前生效的全局配置；
  - 行为变更：`setOverride("__default__")` 从抛错变为生效（原有测试相应改写）；
  - 单群配置与全局配置的优先级为：群覆盖 > 全局默认 > 内置默认；
  - 全局规则的写穿透使用独立的队列标签（`group-config.default.save` / `group-config.default.keywords`），便于日志排查。

## ADR-0029：权限分为全局超管与本群超管，且不做 QQ 角色自动映射

- 状态：已采纳
- 背景：希望「群主/群管理员天然拥有该群的机器人管理权限」。核实官方文档后确认：`GET /v2/groups/{group_openid}/members`（每页 30 条、60 QPM）与 `GET /v2/groups/{group_openid}/members/{member_openid}`（30 QPM）确实返回 `member_role`（`member` / `owner` / `admin`），但两个接口都标注「该能力正在内邀接入中」，且未开通时返回 11253「应用无接口访问权限」（仅白名单机器人可用）。同时原权限模型只有「全局超级管理员」一个高层级，无法表达「只在这个群里是最高权限」。
- 决策：
  1. **拆分权限层级**：新增 `groupSuperAdminIds`（本群超级管理员）。`levelFor(userId, groupId)` 在该群内返回 `SuperAdmin`；`isSuperAdmin(userId)` 仍然只表示全局超管，平台级能力（`/perm`、`/rules all`、`/bind user|groupid`、`/whois`）继续只认它。
  2. **本群超管只在本群生效**：没有群上下文（私信）或其他群时回落为 `Guest` / `Member`，不存在跨群权限。
  3. **手工配置，不做自动映射**：不实现「按 QQ 群主/管理员自动授权」。等成员接口开放白名单后，可在此模型之上接入 `MemberRoleService` 作为角色来源，而无需改动权限层级。
  4. **复用存储**：本群超管写成 `permission_grants` 的 `scope='super_admin'` + 非空 `group_id`（全局超管为 `group_id=''`），避免修改 CHECK 约束（SQLite 无法直接改列约束，需要重建表）。
  5. **种子判定**：只有「存在 `scope='super_admin'` 且 `group_id=''`」时才算已有全局超管；数据库里只有本群超管时仍会用 `ADMIN_USER_IDS` 种子全局超管，避免把全局超管锁死。
  6. **不豁免绑定**：角色授权不会绕过「除 `/help`、`/bind` 外必须先 `/bind qq`」的强制绑定要求。
  7. 指令：`/perm grant|revoke gsuper`（别名 `groupsuper` / `群超管` / `本群超管` / `群超级管理员`）；`/perm list` 与 `/myperm` 分别展示本群超管与全局超管。
- 理由：把「平台级」与「群级」彻底分开可以避免群级管理员获得跨群能力（越权风险），同时为将来的自动映射留好接口；不依赖白名单能力也能立刻交付可用价值。
- 影响：
  - `PermissionPolicy`/`PermissionService` 新增 `groupSuperAdminIds`、`isGroupSuperAdmin`、`grantGroupSuperAdmin`、`revokeGroupSuperAdmin`、`listGroupSuperAdmins`；
  - `/myperm` 输出新增「全局超级管理员」「本群超级管理员」两行；
  - `/perm list` 第一行由「超级管理员」改为「全局超级管理员」，并新增「本群超级管理员」；
  - 私信中缺少群号时先提示「需要提供 group_openid」而不是直接给用法，减少歧义。

## ADR-0030：官方调用域名迁移到 api.bot.qq.com

- 状态：已采纳
- 背景：官方变更记录（20260810）说明「接口调用域名统一为 `api.bot.qq.com`」；项目此前使用 `https://api.sgroup.qq.com`（旧域名仍可用，日志中可见请求成功）。
- 决策：把 `DEFAULT_ENDPOINTS.baseUrl` 改为 `https://api.bot.qq.com`，同步更新测试断言与文档里的日志排查示例。token 域名 `https://bots.qq.com/app/getAppAccessToken` 不变。
- 影响：`QQOfficialClient` 默认走新域名；如需回退可用 `endpoints` 选项覆盖（测试里已有自定义 endpoints 用例）。

## ADR-0031：群扩展配置使用 `group_settings` 键值表，而不是给 `group_configs` 加列

- 状态：已采纳
- 背景：本阶段要给群规则增加 7 个字段（`keywordRecall`、`keywordPunish`、`joinDecision`、`joinRequireClass`、`joinRequireName`、`joinAnswerPattern`、`joinReviewOpinion`）。直接给 `group_configs` 加列会面临：SQLite 不支持 `ADD COLUMN IF NOT EXISTS`，且 `group_configs` 的建表语句与方言适配层需要同步维护，回归风险高、后续每加一个字段都要改 schema。
- 决策：新增键值表 `group_settings`，`CREATE TABLE IF NOT EXISTS group_settings(group_id, setting_key, setting_value, updated_at, PRIMARY KEY(group_id, setting_key))`，承载这批扩展字段；原 `group_configs` 只保留既有列（`enabled`/`wordFilter` 等），并区分 `SETTING_FIELDS` 与 `SQL_FIELDS`：
  1. `GroupConfigStore.persistGroupOverride` 只在该群的 SQL 列字段变化时重写 `group_configs` 行；
  2. 扩展字段单独 upsert/delete 到 `group_settings`；
  3. `load()` 先读 `group_configs`，再把 `group_settings` 按 `group_id` 合并进来；
  4. 全局默认沿用 `__default__` 作为 `group_id`；
  5. `Persistence` 暴露 `groupSettings` 仓储，`SqlGroupSettingsRepository` 实现 `findAll` / `save` / `remove` / `removeAll`。
- 理由：`CREATE TABLE IF NOT EXISTS` 是幂等的，老库升级只需跑一次迁移即可新增表，**完全不需要 ALTER TABLE 或重建表**；键值表对 SQLite / PostgreSQL 语义一致；未来再加配置项只改 `SETTING_FIELDS` 与解析函数，动不到 schema。
- 影响：
  - 新增字段走 `/rules set <字段>` 与 `/rules set all <字段>` 两条路径（复用同一 key-value 写入）；
  - `/rules`、`/rules all`、`/help rules` 的输出需要同时展示 SQL 列字段与扩展字段；
  - 扩展字段的 `clear` 语义是删除该键（回到继承/默认），而不是写入空值。

## ADR-0032：入群审核从「自动通过开关」升级为规则 + 决策模式

- 状态：已采纳
- 背景：实际场景是「入群问题必须回答 班级+姓名」。原来的 `autoApprove` 只能全自动通过，无法要求答案内容，也无法在答错时拒绝或转人工；同时机器人不能修改群昵称（见 ADR-0033），至少要把识别结果结构化地提供给审核人。
- 决策：
  1. 新增 `JoinRuleEvaluator`，输入是申请回答（`verify_message`）与群配置，输出 `{matched, className, name, major, college, year, missing, configIssue?, action, opinion}`；
  2. 规则项为 `joinRequireClass`（答案必须包含班级库里的班级）、`joinRequireName`（必须包含姓名）、`joinAnswerPattern`（附加正则，保存时校验合法性）；
  3. `joinDecision` 五档：`manual`（默认）、`auto_approve`、`approve_on_match`、`reject_on_match`、`reject_on_mismatch`；旧 `autoApprove on` 保留为 `auto_approve` 的便捷别名；
  4. `JoinApprovalService.applyJoinRules` 取代 `autoApproveIfEnabled`，仍然**先官方、后本地**：官方审批失败时申请保持待审批；
  5. 索引缺失、正则无效、规则无法判定时**一律回退人工**（`configIssue` 记录原因），绝不猜测放行；
  6. `/rules set joinReviewOpinion on` 时 `/pending` 附带审核意见；`bot:auto` 作为自动决策的审核人写审计；
  7. 班级数据来自 `data/class.json` 经 `pnpm class:index` 生成的 `data/class-index.json`（`MemberRoster` 负责加载与解析），原始数据与生成索引都**不提交仓库**。`CLASS_INDEX_YEARS` 控制在读入时就过滤年级（默认 2022-2026），避免无关历史班级进入匹配集合。
- 理由：把「解析」与「决策」分开，解析结果可以同时用于审核意见、审计与未来功能；决策模式用枚举而非布尔组合，语义清晰且可测试；「先官方后本地」与「不确定就转人工」符合审核场景的安全默认。
- 影响：
  - 事件路由的 `join_request` 结果新增 `auto_approved` / `auto_rejected` / `queued`；
  - 事件映射器要同时支持两种入群验证方式：`verify_info.method = verify_message`（答案在 `verify_message`）与 `admin_review_qa`（答案在 `review_qa_list[].answer`），并把 `username` / 问题文本透传到推送卡片；
  - `AdminCommandService` 新增 `joinRules` 依赖与 `/rules` 展示、`/pending` 意见渲染；
  - 拒绝理由统一截断到 120 字符（官方限制）。

## ADR-0033：不实现「入群后自动修改群昵称」（官方无该接口）

- 状态：已采纳（受限于官方能力）
- 背景：需求希望入群审核通过后自动把群昵称改成「班级+姓名」。核对官方开放平台「群聊管理」接口列表与变更记录后确认：**没有修改群成员昵称/群名片的接口**；能改昵称的接口只作用于机器人自身资料，成员相关接口只有查询成员、禁言、移出、黑名单等（成员查询本身还是内邀白名单能力）。
- 决策：
  1. 不实现自动改昵称，也不引入任何非官方（第三方协议 / Hook）方案绕过该限制；
  2. 已识别出的班级/姓名结构化保留在 `JoinRuleEvaluator` 的输出里，通过 `/pending` 审核意见与结构化日志呈现，人工据此改名；
  3. 解析结果可继续用于审计、导出与统计；
  4. 如果官方以后开放昵称接口，只需在解析结果之上加一次 `setMemberNickname` 调用，规则层与配置层无需改动。
- 理由：项目定位是「仅用 QQ 官方 API」，为了一个非核心功能引入非官方实现会破坏可维护性与合规性；人工改名一次的成本远低于维护第三方协议栈。
- 影响：文档（README / CONFIGURATION / CHANGELOG）明确写出该限制与替代做法，避免使用者误以为配置后会自动改名片。

## ADR-0034：入群申请推送用「Markdown + 指令按钮」，订阅粒度到群，接收人按审批权限过滤

- 状态：已采纳
- 背景：需求是「审核员可订阅全部/某群的入群申请推送，有申请就推给所有审核员，推送用卡片并带快捷同意/拒绝按钮」。核实官方文档后确认：
  1. **结构化卡片（Ark）只能收、不能由机器人发送**（消息类型支持表：单聊/群聊「结构化卡片 发 ❌」）；
  2. 机器人能发的富消息是 `msg_type=0` 文本、`2` Markdown、`7` 富媒体；
  3. **自定义 Markdown 已对所有机器人开放**（2026-04-23 起，单聊/群聊无需申请模板）；**自定义按钮 `keyboard.content` 是内邀开通能力**，按钮模板也需要申请；
  4. 单聊主动消息受频控（未认证 5 qps & 30 qpm、单关系 20 qpm、每用户每天 1000 条），且用户可在 QQ 客户端关闭「允许主动发送」，关闭后主动消息必失败。
- 决策：
  1. **卡片实现为 Markdown + 内嵌键盘**：正文用 `markdown.content`，底部 `keyboard.content.rows` 放「同意 / 拒绝」按钮；
  2. 按钮用**指令按钮**（`action.type=2`）：点击即发送 `/approve <group_openid> <申请ID>` / `/reject <group_openid> <申请ID> 审核未通过`，并配 `modal` 二次确认、`permission.type=0 + specify_user_ids` 限定接收人。这样按钮与手动输入走**同一套指令与权限校验**，不新增回调面、也不可能绕过权限；
  3. **三级降级**：Markdown+按钮 → Markdown → 纯文本（都带完整指令）。按钮被平台拒绝后机器人级记住该状态，后续不再重试按钮，避免每条推送白打一次；
  4. **订阅只允许两种粒度**：`__all__`（我担任群管理员的全部群）与单个 `group_openid`，存 `notification_subscriptions`；
  5. **接收人 = 订阅了该群 + 当前群有 `canApproveJoin` 权限**；订阅时校验一次、推送时再校验一次，越权订阅不会泄漏申请内容；按用户既有决策，审核员（moderator）不获得入群审批权限，因此订阅时会提示权限不足；
  6. **只推送转人工的申请**（`applyJoinRules` 返回 `manual`），自动通过/拒绝不打扰；
  7. **投递去重持久化**：新增 `notification_deliveries`，主键 `(group_id, request_id, user_id)`；同一申请对同一人只推一次，事件重投、`/sync` 补齐、进程重启都不会重复推送；投递记录随 `AUDIT_LOG_RETENTION_DAYS` 清理；
  8. 推送失败只记日志与投递状态（`sent` / `failed` + detail），不抛错、不影响申请本身；`/notify test` 提供自检入口。
- 理由：Armor 式「卡片」在官方能力里只有 Markdown+键盘这一条路可走；指令按钮复用既有命令体系，是最小惊讶、最少新代码、最安全的方案；三级降级保证没开通按钮白名单的部署也能用；去重表避免主动消息配额被浪费。
- 影响：
  - 新增 `src/services/notifications.ts`、`src/services/joinRequestCard.ts`、`src/db/notificationRepository.ts` 与两张表；
  - `QQOfficialAPI.sendGroupMessage/sendPrivateMessage` 新增可选 `RichMessageOptions`（Markdown + keyboard），并新增按钮/弹窗类型定义；
  - **修复 `instrumentQQOfficialAPI` 之前丢弃可选参数的缺陷**：`sendGroupMessage` / `sendPrivateMessage` 现在透传富消息 options，`removeGroupMember` 透传 `addToMemberBlacklist`，并补上 `updateMemberBlacklist` 调试包装（此前 `kick_blacklist` 经运行时装配后会退化成普通移出）；
  - `/notify` 加入 `/help` 与 `/help notify` 主题；`RetentionService` 增加推送投递清理；
  - 卡片按钮第一行是「同意 / 拒绝」，第二行是**预设拒因**（红色，官方样式 `3` 白底红字）：`拒绝：回答错误` → `请正确回答问题。`，`拒绝：班级姓名` → `请回答正确的班级姓名（如：环工2214小明）。`；点击后把固定文案作为官方 `reject_reason` 提交，按钮不可用时同样的指令会写进正文。
  - **修订（`[Unreleased]`）**：预设拒因已按要求去掉，改为**「同意 / 拒绝 / 自定义理由」**三个按钮——「拒绝」一键用默认拒因（`请正确回答问题。`），「自定义理由」只把 `/reject <申请短码> ` 填进输入框（官方 `enter:false`），由审核员写自己的文案；`/reject <短码>` 不写理由时也用同一份默认文案。行内布局从「两行」收敛成一行（2+2+5=9 ≤ 12 字）。

## ADR-0035：规则配置必须全部可持久化，并由测试守住这条不变量

- 状态：已采纳
- 背景：规则字段是逐批加出来的：先是 `group_configs` 的列式字段，后是 `group_settings` 键值字段。只要有人新增一个字段却忘了加入持久化清单，它就会在内存里生效、重启后静默丢失——这类 bug 不会报错，只会让管理员以为配置没保存，排查成本高。另外还有两处相关缺陷：`main.ts` 曾经漏传 `groupSettings` 仓储，导致扩展字段在真实运行时根本没落库；全局超级管理员在私信里查看 `/help rules` 会被误判为「权限不足」。
- 决策：
  1. **不变量**：`EffectiveGroupConfig` 的每个字段都必须出现在 `SQL_FIELDS`（写 `group_configs` 列）或 `SETTING_FIELDS`（写 `group_settings` 键值）中；
  2. 导出 `PERSISTED_CONFIG_FIELDS = [...SQL_FIELDS, ...SETTING_FIELDS]`，并在 `test/groupConfig.test.ts` 做**双向**校验：生效字段 ⊆ 可持久化字段，且可持久化字段 ⊆ 生效字段（去掉遗留字段名）；
  3. 新增 `test/rulesPersistence.test.ts`：用真实命令层逐字段执行 `/rules set <字段>`（含全局 `all`），`flush()` 后**重新装配 `GroupConfigStore`** 从仓储恢复并断言每个字段；同时覆盖「只有扩展字段的群」和 `removeOverride` 清空两张表；
  4. 生产装配路径（`main.ts` / `test/helpers/persistenceRuntime.ts`）必须把 `groupSettings` 传给 runtime，保证扩展字段真的写库；
  5. 全局超管在私信里查看群指令帮助（`/help rules` 等）直接放行；私信不带群号的 `/rules` 对超管等价于 `/rules all`。
- 理由：把「配置字段 = 可持久化字段」变成一条会被 CI 守住的不变量，比写文档提醒更可靠；端到端重装 store 的测试能同时抓住「漏加入库清单」「仓储没接线」「load 没合并」三类问题。
- 影响：
  - `groupConfig.ts` 新增导出 `PERSISTED_CONFIG_FIELDS` / `PersistedConfigField`；
  - `helpTopics.ts` 的 `isModerator` / `isGroupAdmin` 在私信分支先判 `isSuperAdmin`；
  - `adminCommands.handleRules` 在私信无群参数且调用者是全局超管时返回全局规则视图；
  - 以后新增规则字段的 checklist：加进 `GroupConfig`/`EffectiveGroupConfig`/`DEFAULT_CONFIG` → 加入 `SETTING_FIELDS`（首选）或 `SQL_FIELDS` → 加 `parseSettingValue`/`applySettingField`（键值字段）与 `/rules set` 解析 → 跑 `pnpm test`。

## ADR-0036：用随机 Base62 短码替代系统 id 展示，`/whois` 是唯一还原入口

- 状态：已采纳
- 背景：官方 `join_request_id` 长达 100+ 字符，直接贴进卡片/`/pending` 既难看又难复制；同时 `user_openid` / `group_openid` 属于内部标识，展示出去存在被枚举、被误用（例如拿别人的申请 id 尝试审批）的风险。之前「未绑定就回退显示 openid」的做法仍然暴露了系统 id。
- 决策：
  1. 新增 `short_codes` 表：`code` 为主键、`(kind, target_id)` 唯一，`kind ∈ {user, group, join_request}`；
  2. 短码为 **6 位随机 Base62**（`crypto.randomInt` 逐位生成，**不用自增 ID**），展示时加 `#` 前缀（`#M7K2Q9`）；内存与数据库双重查重，碰撞就重新生成；
  3. 新增 `ShortCodeService`（生成/解析/持久化）与 `DisplayNameService`（统一展示与参数解析）：已绑定 QQ号/群号仍显示解析号，未绑定显示短码，申请单一律显示短码；
  4. 所有命令参数同时接受短码与原有的 QQ号/群号/完整 id（`resolveRequest` 对非短码输入原样返回），保证旧消息与手工粘贴仍可用；
  5. `/whois` 扩展为支持 `#短码`，是**唯一**会输出真实系统 id 的指令（超管限定）；其它用户可见输出只出现 QQ号/群号/短码；
  6. 短码懒生成：第一次需要展示时创建并写穿透到数据库，重启由 `load()` 恢复。
- 理由：随机短码不可枚举、可读、可复制，既解决「太长」，又把系统 id 从所有普通输出里彻底移除；`/whois` 作为受控出口保留排障能力；懒生成避免为从不展示的 id 浪费空间。
- 影响：
  - 新增 `short_codes` 表、`SqlShortCodeRepository`、`ShortCodeService`、`DisplayNameService`，并接入 `runtime` / `main` / 持久化装配；
  - `AdminCommandService` / `NotificationService` / `JoinRequestCard` 全部改用展示名，`/pending`、`/sync`、卡片、`/audit`、`/status`、`/perm list`、`/rules`、`/notify`、`/test` 不再出现系统 id；
  - `JoinApprovalService.applyJoinRules` 增加 `notify` 返回值，配合新群配置 `notifyAutoApproved`（`group_settings` 持久化）决定自动处理是否通知；
  - 短码映射属于伪匿名数据，随数据库一起备份；不参与保留清理（体量很小，且删除后会导致旧消息里的短码失效）。

## ADR-0037：个人资料、活动模块与关键词豁免

- 状态：已采纳
- 背景：需求分三块：① 管理员（审核员及以上）应豁免关键词判断；② 用户可维护个人资料（班级/学院/姓名/学号，学号 11 位、前两位 22-26 决定年级）；③ 完成活动发布/报名/管理，活动可配群号与链接（卡片呈现），报名按学院/年级限制。
- 决策：
  1. **关键词豁免**：`MessageGuardService` 注入 `PermissionService`，`canReviewContent`（审核员及以上）直接返回 Allow，不警告/不撤回/不处罚、不写审计，只记 `moderation exempt` debug 日志；普通成员照常；
  2. **`/profile`**：新增 `user_profiles` 表与 `UserProfileService`。学号必须 11 位且前两位 ∈ {22..26}（年级 = `20` + 前两位）；班级必须存在于 `MemberRoster`（班级库），保存班级自动带出学院；学院/年级可手动覆盖；`/profile clear` 可删除；报名前要求「姓名+学号+班级」齐全；
  3. **活动模块**：`ActivityService` 增加活动短码（6 位随机 Base62，`activity_details.code` 唯一索引）、链接、学院/年级白黑名单、`findByCode/updateActivity/checkEligibility/findRegistration`；扩展字段放独立的 `activity_details` 表，沿用「新表幂等升级、不改老表」的经验；
  4. **报名规则**：黑名单优先，白名单为空表示不限；年级取学号前两位；学院匹配允许简称（`环境` 命中 `环境科学与工程学院`）；
  5. **权限**：活动发布/修改/开停/看名单 = `canApproveJoin`（群管理员+）或活动发布者本人或全局超管；报名/取消/详情对所有已绑定用户开放；
  6. **卡片**：抽出 `RichMessageSender`（Markdown+按钮 → Markdown → 纯文本三级降级，按钮白名单被拒后机器人级记住），入群申请卡片与活动卡片共用，避免两份降级逻辑；
  7. **展示**：活动一律用短码 `#A7K2Q9`，与 ADR-0036 的系统 id 策略一致。
- 理由：资料是活动限制的前提，先落库再报名才能保证规则可执行；活动扩展字段独立成表避免 ALTER 迁移；三级降级与短码复用既有基础设施，代码量与风险最小。
- 影响：
  - 新表 `user_profiles` / `activity_details`，新服务 `UserProfileService` / `ActivityCardService` / `RichMessageSender`；
  - `AdminCommandService` 新增 `/profile`、`/activity`（含 `/help profile`、`/help activity` 主题），`MessageGuardService` 新增可选 `permissions` 参数；
  - `NotificationService` 的三级降级逻辑迁移到 `RichMessageSender`（行为与 detail 命名保持不变，测试同步）；
  - 学号样例统一为 `22123456789` 这种「22 + 9 位」格式（不是 `2022…`）。

## ADR-0038：班级数据一次加工成 JSON + SQLite，别名表全局且仅超管可维护

- 状态：已采纳
- 背景：需求三块：① `/profile set` 要能一条消息填完（顺序/分隔符随意、甚至无分隔符）；② `data/class.json` 要一次加工成"格式化数据"供 profile 模块与入群审批复用，并建立学院/班级对照；③ 需要一张"允许管理员维护的自定义别名表"，把习惯写法映射到班级库规范名；另需 `/whois` 支持查"QQ ↔ 个人资料"。
- 决策：
  1. **智能解析**：班级固定由"班级库最长命中"切分（`findClassIn` 忽略空白、长名优先），11 位数字=学号，剩余 2-4 连续汉字=姓名，学院可在文本里命中；**歧义或残留一律整体不写入**并列出识别结果（不猜），写入前先整体校验（学号前缀/班级存在/姓名长度）再落库；`字段=值` 作为消歧后门；
  2. **class.json 产物**：`pnpm class:index` 同时出 JSON（运行时加载，新增 `colleges`/`collegeMajors`/`majorColleges` 对照）与 SQLite（`meta`/`colleges`/`majors`/`classes`，供离线分析与别名联查）；产物仍在 gitignored 的 `data/`，**两份都不提交**；核心逻辑抽到 `scripts/classIndex.mjs` 以便在进程内测试（避免 spawn）；
  3. **别名表**：新表 `class_aliases(alias PK, target, kind, updated_at)`，`ClassAliasService` 内存 Map + 写穿透队列；**目标类型由规范名在班级库里的身份自动判定**，不让用户填 `kind`；别名**先展开成规范名**再交给现有匹配逻辑，因此 profile 识别与入群审核共用一套代码；
  4. **别名范围**：**全局一份**，仅全局超级管理员可维护（用户确认）。理由：班级库本身就是全局数据，别名是它的修正视图；若做群级会在同一班级上产生互相冲突的叫法，收益低、复杂度高（需 `group_id` + 群优先覆盖语义）；
  5. **`/whois profile`**：用**子命令**而不是改默认输出，权限收紧到全局超管（个人资料属个人信息，不开放给群管理员），支持 `QQ号 / userId / #用户短码`。
- 理由：把"规范名"集中在班级库、"习惯写法"集中在别名表，两者都先归一化再匹配，避免在 profile 和入群审核里各写一套模糊匹配；SQLite 副本让后续离线核对与联查不必再解析 2.9 MB JSON。
- 影响：
  - 新表 `class_aliases`，新服务 `ClassAliasService`，新仓储 `SqlClassAliasRepository`（SQLite/PostgreSQL 同一实现）；
  - `AdminCommandService` 新增 `/alias`（`list|set|del`），`/menu super` 与 `/help alias` 同步；`ProfileParser` 与 `JoinRuleEvaluator` 新增可选别名注入点（未注入时行为不变）；
  - `scripts/build-class-index.mjs` 变薄，逻辑移到 `scripts/classIndex.mjs`；新增 `CLASS_INDEX_SQLITE_FILE`（`-` 跳过）；
  - 真机功能：`/profile set` 智能识别、`/whois profile`、`/alias` 各有验收行（J21-J26）。

## ADR-0039：短码去小写、`/whois` 结果只走私信、年级统一两位、仓库不出现真实标识

- 状态：已采纳
- 背景：真机试用后用户提出四条要求：① 文档里不要出现真实 QQ号；② 短码不要出现小写字母；③ `/whois` 结果可能涉及隐私，只在私信里给，群里可用 @ 指定查谁；④ 个人资料年级只允许两位，不接受四位完整年份。
- 决策：
  1. **短码字符表去掉小写**：`ALPHABET_62` → `ALPHABET_36`（`0-9A-Z`），`randomBase62` → `randomCode`；`short_codes` 与活动短码（`activity_details.code`）共用同一生成器；
     历史遗留的含小写短码由一次性迁移重生成（见 ADR-0053）；解析仍大小写不敏感，方便手输；
  2. **`/whois` 只走私信**：新增 `NotificationService.sendPrivateCard`（包装 `RichMessageSender.sendToUser`）复用 `/notify` 的私信通道；群内发指令时结果私信给操作人，群里只回一张不含内容的提示卡；私信失败只提示「先私聊机器人再试」，**禁止降级到群里**；权限不足/用法/未找到映射等不含隐私的提示仍在原处回；目标解析新增官方 at 段（`<@!openid>`），`@昵称` 反查不了时明确提示替代写法；
  3. **年级统一两位**：`yearFromStudentId` / `normalizeYear` 都返回两位，四位输入直接报错；班级库里的四位年份写入 profile 时用 `toShortYear` 转换；活动 `allowYears` 只接受两位（库里的历史四位值由一次性迁移收敛，见 ADR-0053）；
  4. **仓库隐私守卫**：README/文档示例里的真实 QQ号、群号、openid 全部替换为明显占位的假值（`10001` / `654321` / `123456789` / `0123456789ABCDEF0123456789ABCDEF`），并新增 `test/privacyGuard.test.ts` 扫描 `src`/`test`/`scripts`/`docs`/README/CHANGELOG：
     形状规则是「9-12 位未登记数字」「32 位十六进制串」「6-8 位十六进制 + `...`」，命中不在占位符白名单就失败。
     **守卫测试自身绝不保存真实值（连片段都不保存）**——把真实值写进守卫等于换个地方泄露；需要按精确值兜底时用本地环境变量 `PRIVACY_GUARD_IDS`（逗号分隔），真实值只留在本地环境。
- 理由：小写字母在口语与手抄场景容易与数字混淆（`l/1`、`o/0`），去掉小写后短码更可靠；`/whois` 是唯一会暴露真实系统 id 的入口，把它限制在私信里，等于把"越权/围观"风险降到最低；年级两种写法（`22` / `2022`）长期看必然产生对账与判断 bug，趁数据量小统一成两位。
- 影响：
  - 新方法 `NotificationService.sendPrivateCard`；`ShortCodeRepository` 新增 `replaceCode`；
  - `/whois` 的群内输出语义改变（提示卡），私聊输出不变；相关测试改为断言私信内容；
  - `user_profiles.year` 历史数据由一次性迁移收敛，活动 `allowYears` 输入格式收紧；
  - 新增守卫测试 `test/privacyGuard.test.ts`，示例值统一为 `10001` / `654321` / `0123456789ABCDEF0123456789ABCDEF`。

## ADR-0040：活动卡片改回调驱动 + 按群订阅推送（§B2）

- 状态：已采纳
- 背景：B1 已经把活动逻辑（候补、冻结名额、递补方式、截止时间）做进 `ActivityService`，
  但交互仍是「Markdown + 指令按钮」：用户点「报名」只是把 `/activity join #码` 填进输入框，
  要再发一次消息；活动配置只能手输 `/activity set`；「发布新活动」没有任何触达手段，
  群里也没有可靠的 @全体（真机已确认做不到）。
- 决策：
  1. **成员卡 / 配置卡 / 管理卡 / 名单卡四张子卡**，全部 `renderCard()`（Markdown + 内嵌按钮 + 纯文本降级）。
     按钮按 `docs/CARD-STANDARD.md` 分类：导航 / 查看 / 翻页 / 开关 / 枚举 / **固定动作**都用**回调**，
     需要自由文本或不可逆的用**指令按钮**；回调按钮也支持官方 `modal` 二次确认
     （报名 / 取消报名 / 取消活动）。
  2. **回调命名空间 `activity`**（`cb:activity:<action>[:args]`），在 `runtime.ts` 的
     `callbackRenderers` 注册；**renderer 内部必须重新做权限校验**（不能信按钮）：
     报名 / 取消报名 / 订阅 = 任意成员；配置 / 发布 / 关停 / 释放 / 名单 / 导出 / 统计 =
     `canManageActivity(userId, activity)`（超管 / 活动发布者 / 群管理员）或超管；
     回调参数用**活动短码**（用户可见标识），解析失败回一张「活动不存在」卡。
  3. **消息落点（隐私优先，用户确认）**：群里报名 / 候补只回 `<@!申请人>` + 非隐私文案
     （`报名成功 · 当前 X/Y` / `已进入候补 · 第 N 位`），**不出现**姓名/学号/班级/学院；
     报名失败的**具体原因只走私信**，群里只说「原因已私信」（私信失败时提示「先私聊机器人再试」，
     **绝不**降级到群里）；私聊操作时回执可以包含姓名/学号/序号/人数；
     `manual` 模式取消报名不在群里公开说明谁退出，只在管理卡体现「待释放名额 +1」。
  4. **递补只私信**：`auto` 模式取消即递补、管理卡「释放名额」递补候补第一位，
     被递补者私信收到「你已递补成功（当前 Y/Z）」，**不往群里发**。
  5. **发布 / 变更 / 取消的通知**：发布 = 群里发成员卡 + 操作者私信回执 + **给该群订阅者私信活动卡**；
     变更 = 私信已报名 + 候补（`kind: "changed"`）；取消 = 私信全部当事人。
     因为真机确认**无法 @全体成员**，`mentionAll=true` 时只给操作者一条
     「机器人无法 @全体成员，如需通知全群请手动 @ 一条」的提示，**不假装能 @**。
  6. **新表 `activity_subscriptions`（按群订阅）与 `activity_notifications`（去重 + 每日计数）**：
     主动私信有官方额度（单用户每天 1000 条、单关系 20 qpm、未认证 5 qps & 30 qpm），
     用户还能关闭「允许主动发送」。因此通知**只发给订阅者 / 当事人**，
     按 `(activity_id, user_id, kind)` **去重**（主键，重启后不重复），
     并按 `ACTIVITY_NOTIFY_DAILY_LIMIT`（默认 3，`0` = 不限制）**每人每天封顶**；
     发送失败只记 warn，不影响活动本身。
  7. **§B3 是可选依赖**：统计图片与 CSV 导出通过 `ActivityCardService` 的
     `stats` / `exportService` 注入项**条件生成按钮**；未装配时按钮不出现，
     回调被直接调用也只会得到「文字统计卡」/「导出服务未装配」提示，不会抛错。
- 理由：回调按钮把「查看 / 开关 / 枚举 / 固定动作」压缩成一次点击，是用户确认的交互方向；
  活动配置项多（名额 / 限制 / 截止 / 递补 / 开关 / 起停），拆成子卡比在一张卡上硬塞更符合
  官方 5 行 × 12 字约束；把「隐私字段只走私信」当成硬规则，避免群里刷屏与信息泄露；
  去重 + 封顶是对官方主动消息额度的必要尊重，否则一次集中变更就会让后续通知全部失败。
- 影响：
  - 新增 `src/services/activityNotifications.ts`、`src/db/activitySubscriptionRepository.ts`、
    `src/db/activityNotificationRepository.ts` 与两张新表（`CREATE TABLE IF NOT EXISTS`，老库无需 ALTER）；
  - `src/services/activityCards.ts` 重写为 `ActivityCardService`（四类卡 + 学院/年级子卡 + 订阅按钮），
    `ActivityCardInput` 改为「活动 + 报名 + 候补 + 查看者权限」；
  - `AdminCommandService` 新增 `activityCallbackCard()`（回调总入口）、活动指令改为返回 `CardResult`、
    私信回执统一走 `cardSender()`（优先 `richMessages`，其次通知服务的发送器）；
  - `NotificationService` 新增 `richMessageSender` getter，让活动卡片与入群推送共用同一条通道
    （同一个键盘降级状态）；
  - 新增 env `ACTIVITY_NOTIFY_DAILY_LIMIT`；`/activity` 帮助主题、README、CONFIGURATION、
    ACCEPTANCE（J32–J40）与 CHANGELOG 同步更新；
  - `/activity` 列表卡改为按「报名中 / 草稿 / 已结束」分组，行按钮改为回调；
    原有 `/activity` 全部子命令保留为降级路径。

## ADR-0040 补充：统计图片 / 富媒体上传 / CSV 导出（§B3）

- 状态：已采纳
- 背景：ADR-0040 把「统计图片 / 导出 CSV」两个按钮留成了可选接线点（未装配就不生成）。
  B3 把实现补上时必须回答三个真机问题：官方**没有**「multipart 直传文件字节」的接口，
  统计图的**中文字体**从哪来，以及名单里的学号 / 班级 / 学院怎么送出去才不泄露。
- 决策：
  1. **群图片上传走官方的两条官方路径，不做私造**：官方「群聊富媒体上传」
     （`POST /v2/groups/{group_openid}/files`）只接受 `url` 直传或分片上传合并，请求体
     `{ file_type, url?, srv_send_msg, file_name?, upload_id? }`，响应
     `{ file_uuid, file_info, ttl }`；`file_info` 是序列化二进制，官方要求**原样透传**到
     发消息接口的 `media.file_info`。本地渲染出来的 PNG 没有公网 URL，因此 `uploadGroupImage`
     走**分片**：`upload_prepare` → 逐片 `PUT` 预签名 URL → `upload_part_finish` →
     带 `upload_id` 调 `files` 合并。三条路径全部可在 `QQOfficialEndpoints` 覆盖
     （`groupFileUpload` / `groupFileUploadPrepare` / `groupFileUploadPartFinish`）。
     `AsyncTransport` 增加**可选**的 `requestRaw`（分片 `PUT` 既不是 JSON 也不带机器人鉴权头），
     `FetchTransport` 实现它；没实现时直接抛错并降级，不伪造成功。
  2. **发送图片 = `msg_type: 7`**：`{ msg_type: 7, media: { file_info }, msg_id? }`；
     `QQOfficialAPI` 新增 `uploadGroupImage` / `sendGroupImage`，`FakeQQOfficialAPI`
     记录 `uploadedGroupImages` / `sentGroupImages` 并提供 `failGroupImages` 失败开关。
  3. **字体系统优先，下载兜底，缓存不随包提交**：先探测
     `SYSTEM_FONT_PATHS`（Windows 雅黑 / Linux Noto CJK / 文泉驿 / macOS 苹方），
     找不到才从 `ACTIVITY_STATS_FONT_URL`（默认 Noto Sans SC 官方发布地址）下载并缓存到
     `data/fonts/`。`data/` 整目录已被 `.gitignore` 忽略，因此**缓存字体不随包提交**；
     缓存文件名不带版本号（避免隐私守卫把长数字当成可疑标识）。
  4. **`@napi-rs/canvas` 是可选依赖，缺失必须优雅降级**：用**变量拼包名**动态 `import()`
     （静态可解析的 `import(...)` 会让 `tsc` 在依赖缺失时直接报「找不到模块」，把可选依赖
     变成编译期硬依赖）。`ActivityStatsService.render()` 把「拿不到依赖 / 拿不到字体」统一
     转成 `undefined`，由调用方降级为**文字统计卡**；**绝不让启动或活动回调失败**。
     沙箱里装不上原生包时，这条降级路径正是被测对象（`test/activityStats.test.ts`）。
  5. **发送能力单独判断**：`ActivityStatsLike` 增加 `canSend`，卡片服务只在**既能渲染又能发送**
     时生成「统计图片」按钮——否则会出现「点了却没反应」的入口。渲染成功但上传/发送失败
     时同样降级为文字统计卡（用户拿到数据比拿到半张图重要）。
  6. **CSV 只私信给操作者**：`ActivityExportService` 生成
     `序号,姓名,学号,班级,学院,备注,候补`（候补行最后一列 `候补`），用
     `RichMessageSender.sendPlainToUser` 以代码块私信给操作者本人；学号 / 班级 / 学院
     都是隐私字段，**群里不回执内容**。超过单条消息长度上限（默认 1800 字符）时不硬塞，
     改成私信提示用 `/export #短码` —— 被平台截断的半份名单比没有名单更危险。
- 理由：官方接口只有 URL 直传与分片两条上传路径，硬造 multipart 只会在真机上 400；
  字体「系统优先」避免每次部署都下载几十 MB，而「下载兜底 + gitignored 缓存」又保证了
  容器/服务器环境（往往没有中文字体）仍然能出图；把可选依赖做成**运行时动态加载**，
  才能真正做到「装不上也不影响启动」——这是 B3 唯一的硬性可用性要求。
- 影响：
  - 新增 `src/services/activityStats.ts`（渲染 + 排版 + 字体解析 + 发送）、
    `src/services/activityExport.ts`（CSV 生成 + 私信）；
  - `src/adapters/qqOfficial.ts` 新增两个 API 方法、三个可配置 endpoint、
    `requestRaw` 可选能力与 `buildGroupImagePayload` / `parsePreparedUpload` / `extractFileInfo`；
    `src/adapters/fetchTransport.ts` 实现 `requestRaw`；`src/core/instrumentation.ts` 补齐两条日志；
  - `ActivityCardService` / `AdminCommandService` 新增 `setActivityExtras()`（两处必须同步，
    否则会出现「有实现没入口」）；`activity:stats` 成功回「已发送统计图」卡、失败或降级回文字统计卡；
  - 新增 env `ACTIVITY_STATS_FONT_URL`；README / CONFIGURATION / ACCEPTANCE（J41–J44）/
    CHANGELOG 同步更新。

## ADR-0040 补充：群内静默 + 多群绑定 + 满员广播（§B4）

- 状态：已采纳（**优先于 ADR-0040 第 3 条的群内回执**）
- 背景：ADR-0040 的群内报名回执虽然不含隐私字段，但在几十人的群里仍然会刷屏
  （每人报名一条「@本人 + 报名成功」），而报名结果本身对其他人没有价值；
  同时一个活动常常要在多个群同时推广（主群 + 年级群 / 学院群），
  原来「活动只归属一个群」的表达力不够；名额刚满时也需要一个自然的「已满」公告，
  但机器人**无法 @全体成员**，只能靠卡片本身传递信息。
- 决策：
  1. **群内报名 / 取消报名一律静默**：群里点回调或手输 `/activity join|quit`
     都**不发任何群消息**（连「原因已私信」都不发），成功 / 候补 / 失败原因一律私信本人。
     实现对 `CommandResult` 增加 `silent?: boolean`，`ensureCard` **原样保留**该字段，
     `eventRouter` 透传到 `kind:"command"` 的结果，`gatewayRunner` 在
     `result.silent === true` 时**跳过一次 `sendReply`**；
     `cb:activity:join|quit` 的 renderer 在私信成功后**返回 `undefined`**（只回包，不发言）。
  2. **唯一例外**：私信发送失败（没私聊过机器人 / 关闭主动消息 / 被限流）时，
     群里允许回一条**不含任何结果**的提示「`<@!申请人>` 私信发送失败，请先私聊机器人再试」，
     否则用户会以为点了没反应。**绝不**把结果或原因降级到群里。
     私聊里用同样的指令仍然原地回复（可含姓名 / 学号 / 班级 / 人数）。
  3. **活动可绑定多个群**：新增 `activity_groups (activity_id, group_id, created_at)`
     与 `ActivityGroupRepository`；`ActivityService` 增加
     `bindGroup` / `unbindGroup` / `listBoundGroups`（幂等；`createActivity` **自动绑定创建群**；
     `load()` 读回绑定关系）。`activities.group_id` 仍然是**归属群**（创建地与权限依据），
     绑定关系是**发布与广播的目标群集合**；没有任何绑定行时回落到归属群
     （老活动与极简单测不需要显式绑定）。
     `/activity bind|unbind <#短码> <群号|#群短码>` 与配置卡上的「绑定群」子卡（每页 5 个 + 解绑回调）。
  4. **发布与重发打到所有绑定群**：`open` / `重发卡片` 逐个群发送并**记录每个群的成功 / 失败**，
     操作者的私信回执列出「成功 N 个 / 失败 N 个」与失败群号（展示用群号，不暴露 openid）。
  5. **满员广播**：`joinActivity` 的 registered 分支返回 `becameFull`（本次报名后恰好满员）；
     调用方随后在**所有绑定群**发一张「活动已满 X/X」卡（含「后续报名将自动进入候补队列
     （当前候补 N 人）」与截止时间）。**每个群只发一次**：复用 `activity_notifications`
     去重表，键为 `(activity_id, "group:<群ID>", "full")`——群消息不占用户的每日私信额度。
  6. **群消息通道**：`ActivityNotificationService` 的构造选项增加可选 `groupSender`
     （runtime 注入 `RichMessageSender`），`notifyGroupsCard()` 只在**发送成功**的群写去重行，
     失败不写（下次重试仍会尝试）；未装配通道时返回 `available: false`，静默跳过。
- 理由：报名结果是「私事」，群消息应当只承载对所有人都有价值的信息（卡片 / 已满 / 发布回执）；
  把「群内静默」做成 `CommandResult.silent` → `EventRouter` → `gatewayRunner` 的**透传链路**，
  而不是在 handler 里特判「这是群消息还是命令」，是为了让后续任何「结果只能私信」的指令
  复用同一条路径（`/whois` 已经在用同款思路）。绑定多个群比「复制多个活动」更贴近真实运营：
  名额、候补、名单只有一份，公告可以多处。
- 影响：
  - 新增 `src/db/activityGroupRepository.ts` + `activity_groups` 表（`CREATE TABLE IF NOT EXISTS`），
    接入 `persistence.ts` / `runtime.ts` / `main.ts` / `test/helpers/persistenceRuntime.ts`
    与 `test/migrate.test.ts` 的建表断言；
  - `ActivityService` 的 `joinActivity` 返回值新增 `becameFull` / `registered`；
    新增 `bindGroup` / `unbindGroup` / `listBoundGroups` / `isGroupBound`；
  - `ActivityCardService` 新增 `fullCard()`（满员广播卡）与 `bindGroupsCard()`（绑定群子卡）、
    `groupLabel` 选项；配置卡正文增加「绑定群」行与「绑定群」入口；
  - `AdminCommandService`：`CommandResult` / `CardResult` 新增 `silent`；
    `cb:activity:join|quit` 命中静默时返回 `undefined`；
    新增回调 action `bindings` / `bind` / `unbind` 与命令 `/activity bind|unbind`；
    `publishActivity` / `handleActivityResend` 改为多群；
    新增 `announceActivityFull()`（满员广播）；
  - `ActivityNotificationKind` 增加 `full`；`notifyGroupsCard()` / `isGroupCardSent()`；
  - 帮助主题（activity）、README、CONFIGURATION、ACCEPTANCE（J45–J48）、CHANGELOG 同步更新。

## ADR-0041：规则菜单重构 + 字段级继承 / 恢复（§C）

- 状态：已采纳
- 背景：旧 `/rules` 只有「概览 + 开关 / 入群决策 / 命中处罚」三张子卡，
  开关标签显示的是「点一下会变成的结果」（`过滤 关` = 点击后变关），与卡片标准
  「按钮显示当前状态」相反；关键词只能整表用 `/rules set keywords a,b,c` 覆盖（不能在卡片上逐条增删）；
  学院 / 年级白黑名单只能手输；全局规则卡是纯文本，看不到「哪些群覆盖了哪些字段」；
  而且**覆盖与继承在展示上区分不出来**——用户无法判断某个值是本群设置的还是继承来的。
- 决策：
  1. **字段级覆盖查询与清除**（`src/services/groupConfig.ts`）：
     `overriddenFields(groupId): Set<keyof GroupConfigOverride>` 返回显式覆盖过的字段
     （内存 override 行 + `group_settings` KV；`__default__` 是全局）；
     `clearFields(groupId, fields)` 只清这些字段的覆盖：`group_configs` 对应列置 `NULL`
     （**只清列，不动其它列**，避免整行快照把别的列清空）、`group_settings` 对应 KV 行删除；
     全局清字段回落到 `builtinDefault`（种子默认），其它全局覆盖保留。
     `listOverrideSummaries()` 给全局卡「覆盖率总览」用。
  2. **「显式设置」与「继承」分开记录**：新增 `overridden` / `overriddenDefault` 集合，
     值等于默认值的显式设置**也算覆盖**（否则「恢复本页继承」会无法区分
     「明明设置过、只是恰好等于默认」与「从未设置」）。构造函数传入的默认值等价于
     「显式配置的种子默认」，清掉持久化覆盖后仍算显式（回落目标是种子而不是内置空值）。
  3. **仓储层配合**：`GroupConfigRepository` 增加 `clearColumns(groupId, fields)`
     （`GROUP_CONFIG_COLUMNS` 白名单拼 `UPDATE ... SET col = NULL`，关键词不在列里、
     仍由 `replaceKeywords` 负责）；`GroupSettingsRepository.remove` 已存在，直接复用。
  4. **按钮语义统一为「显示当前状态」**：开关标签 `关键词过滤 开`（当前=开），
     点击后切换并回到同一张子卡；枚举当前值用 `● ` + 高亮。每张子卡正文逐条列
     `字段：当前值（继承全局 / 本群覆盖）`，底部是「恢复本页继承」（二次确认，
     调 `clearFields`，只清本页字段白名单）+「返回规则」；概览卡是
     「本群覆盖：…（其余继承全局）」+ 5 个子卡 + 「恢复全部继承」（二次确认，等价旧 `removeOverride`）。
  5. **关键词逐条增删**：新增 `/rules add keyword <词>`、`/rules del keyword <词>`
     （权限同 `canManageRules`；trim、去重、单条 ≤50 字；不存在会明确报错）。
     关键词子卡每页 3 条、每条一个「删」回调，另有「加词」（指令按钮预填）与「清空」（二次确认）。
     回调 `cb:rules:delKeyword:<群>:<序号>:<页码>` / `cb:rules:clearKeyword:<群>`。
  6. **学院 / 年级点选子卡**：学院来自 `MemberRoster.listColleges()`（每页 4 个、一行一个，
     `●` 标记已选、点一下切换、翻页回调、白/黑名单切换）；年级用 `PROFILE_ENTRY_YEARS`（22–26）。
     落地为 `allowColleges/denyColleges/allowYears/denyYears` **字段级覆盖**
     （为此给 `GroupConfig` 增加这四个列表字段，加入 `SETTING_FIELDS` 走 KV，不需要迁移）。
  7. **全局规则卡同构 + 覆盖率总览**：`/rules all` 改成与群规则**同一套子卡结构**
     （目标 `DEFAULT_GROUP_ID`），正文标明「只影响未覆盖的群」；
     底部「覆盖率总览」用 `listOverrideSummaries()` 分页列出「群 + 覆盖字段数 / 字段名」。
  8. **保留降级路径与权限**：`/rules set <字段> <值>`（含 `all`）、`/rules all`、`/rules` 行为兼容；
     新增回调 action `resetPage` / `resetAll` / `delKeyword` / `clearKeyword` / `panelPage` /
     `rosterToggle` / `overrides`，全部在 `runtime.ts` 的 rules renderer 里**重新做权限校验**
     （查看 = `canReviewContent`，修改 = `canManageRules` 或超管；全局 = `isSuperAdmin`）。
- 理由：卡片标准要求「按钮显示当前状态 + 列表分页 + 越权不静默」，
  而字段级继承是「多群配置」能力的关键——看不到继承关系就没人敢改规则。
  把「清除」做在**字段**粒度（而不是整群 `removeOverride`）是必要的：
  大多数场景只想恢复某一项（比如把关键词恢复成全局默认），而不是丢掉本群全部定制。
- 影响：
  - `src/services/groupConfig.ts`：新增 `overriddenFields` / `clearFields` / `listOverrideSummaries`
    与 `overridden` / `overriddenDefault` / `seedDefault` 状态；`GroupConfig` 新增
    `allowColleges/denyColleges/allowYears/denyYears`；`SETTING_FIELDS` 同步扩展
    （`PERSISTED_CONFIG_FIELDS` 仍等于全部生效字段，`test/groupConfig.test.ts` 的清单断言继续成立）；
  - `src/db/groupConfigRepository.ts`：新增导出 `GROUP_CONFIG_COLUMNS` 与 `clearColumns`；
    `test/helpers/fakeGroupConfigRepositories.ts` 的 `saveOverride` 改为**只落列字段**
    （之前整份快照会把 KV 字段也塞进 `group_configs` 行，导致 `clearFields` 后重载又「复活」）；
  - `src/services/adminCommands.ts`：重写 `rulesCard` / `rulesPanelCard` / `toggleRulesCard` /
    `globalRulesCard`，新增 `delKeywordCard` / `clearKeywordsCard` / `resetRulePageCard` /
    `resetAllRulesCard` / `rosterToggleCard` / `ruleOverridesCard` 与关键词增删命令；
    `parseRuleSetting` 增加 `allowColleges/denyColleges/allowYears/denyYears` 与
    `wordFilterEnabled` 等字段别名；
  - `src/runtime.ts`：rules renderer 覆盖新 action 并透传分页 / 模式参数；
  - `src/services/menu.ts` / `helpTopics.ts`、README、CONFIGURATION、ACCEPTANCE（J49–J56）、
    CHANGELOG 同步更新。

## ADR-0042：黑名单双层作用域 + 处罚/申诉短码记录 + 处罚通知独立订阅频道（§A5 / §B7 / §B8）

- 状态：已采纳（0.12.0）
- 背景：
  - 群管理需要「本群拉黑」与「全站拉黑」两种粒度，且必须**先于一切入群规则**生效，
    否则自动通过 / 名单筛选会把黑名单用户放进来；
  - 审核员希望处罚后能立刻在**私信卡片**上改处罚（解除 / 改时长 / 踢出 / 拉黑），
    而不是回到群里手输指令；被处罚人需要有申诉入口；
  - 官方对「处罚 / 申诉」没有任何结构化载体，只能自己建记录并给出**对外可读**的编号。
- 决策：
  1. **黑名单分两层**：`blacklist_entries` 的 `scope` 取 `group`（`group_id` 非空）或
     `global`（`group_id` 空串）。本群黑名单在审批时只影响该群；全局黑名单影响机器人
     **所有已绑定群**（`identity_bindings` 里 `kind=group` 的群）。命中即拒绝，
     优先级高于 `joinDecision` / 名单筛选 / 班级姓名等一切规则。
  2. **本群黑名单同时调官方群拉黑接口**：官方接口要求目标不在群中，所以顺序是
     **先 `removeGroupMember`、再 `updateMemberBlacklist(add)`**；官方调用失败只记日志，
     本地表仍然拦截（审批拒绝 + 已在群内踢出）。全局黑名单不调官方接口（它是群级的）。
  3. **处罚记录用 6 位随机短码**（`punishment_records.record_id`），不复用 `short_codes`
     表：老库的 `short_codes.kind` CHECK 约束加不了新类型，而短码生成本来就是纯函数
     （`randomCode()`），内置一份即可。申诉记录同理（`appeal_records.appeal_id`）。
  4. **处罚记录不保存消息原文**（延续 ADR-0005）：只存命中规则说明、实际动作、
     `message_id` 与执行结果，卡片上不展示原消息。
  5. **处罚通知是独立订阅频道**：复用 `notification_subscriptions` 表，存储 scope 加
     `punish:` 前缀区分于入群申请的裸 scope；频道内接收人按 `canReviewContent`（审核员+）
     过滤，`join` 频道仍按 `canApproveJoin`（群管理员+）过滤。因此 `punish:` 前缀对老数据
     是向后兼容的（老行天然属于 `join` 频道，无需迁移）。
  6. **申诉不要求绑定 QQ 号**：被处罚的人可能从未 `/bind`，`/appeal` 因此加入绑定豁免，
     且群内提交**完全静默**（结果只走私信），避免在群里暴露申诉行为。
- 理由：
  - 双层作用域把「影响面」显式化，权限也随之分层（本群=审核员+，全局=仅全局超管）；
  - 内置短码比扩 `short_codes` 表安全：不动老库约束、不需要迁移，也不影响已有短码；
  - 独立频道让审核员能只订阅自己关心的那一类通知，避免处罚通知与入群申请互相打扰；
  - 不保存原文是隐私底线，卡片只给「谁、因什么规则、被怎么处理、记录号是多少」。
- 影响：
  - `src/db/schema.ts` / `persistence.ts`：新增 `blacklist_entries` / `punishment_records` /
    `appeal_records`（`CREATE TABLE IF NOT EXISTS`，老库自动补表）；
  - 新增 `BlacklistService` / `PunishmentService` / `AppealService` / `ModerationNotifier`
    与 `commands/{blacklist,punish,appeal}Commands.ts`、`moderationCards.ts`；
  - `NotificationService` 扩展 `NotifyChannel`（`join` / `punish`）与 `pushToSubscribers()`；
  - `JoinApprovalService` 新增黑名单短路（官方拒绝失败则退回人工，避免本地与官方不一致）；
  - `MessageGuardService` 在处罚后建记录并推送，群内警告卡带「我要申诉」按钮；
  - `RetentionService` 清理超期处罚记录与**已处理**申诉（待处理申诉不自动清理）；
  - 新增回调命名空间 `cb:blacklist:*`、`cb:punish:*`、`cb:appeal:*`，runtime 统一重新鉴权。

## ADR-0043：申诉入口用「群内按钮 + 私信指令」双通道，且按钮不直接建单

- 状态：已采纳（0.12.0）
- 背景：官方按钮没有输入框（`action.modal` 只有确认/取消），申诉又需要「理由」这种自由文本；
  回调按钮在群聊里点击后，`CallbackRouter` 默认把返回的卡片发到**群**里，会泄露申诉行为。
- 决策：
  1. 群内警告卡片上的「我要申诉」是**回调按钮**（`cb:appeal:new:<短码>`，带
     `permission.specifyUserIds=[当事人]`）。renderer **不返回卡片**（`undefined`，只回包），
     而是主动**私信**一张引导卡，卡片里给出 `command` 按钮 `/appeal #短码`；
  2. 真正的申诉单由 `/appeal #短码 [理由]` 创建（私信里命令按钮会自动发送，群里则填入输入框）；
  3. 按钮点击不建单，因此不存在「空理由申诉单」；同一处罚的同一人重复提交只更新理由。
- 理由：既保留「一键入口」的便利，又不把申诉内容暴露在群里，也不依赖官方按钮支持输入框。
- 影响：`src/services/messageGuard.ts`（警告卡加按钮）、`appealCommands.ts`（`new` 分支返回
  `undefined` + 私信引导）、`moderationCards.ts`（`buildAppealGuideCard`）。

## ADR-0044：不做「活动签到统计」（C4 取消）

- 状态：已决定不做（2026-09-26，用户确认）
- 背景：`ROADMAP.md` Phase 2 与 `README.md` 的规划里一直挂着「活动报名 → 签到统计」；
  报名模块已具备「报名 / 候补 / 满员广播 / 定时提醒 / 名单 / 统计图片 / CSV 导出」全链路。
- 决策：**不做签到**。不新增 `activity_checkins` 表、不加签到按钮 / 口令核销 / 管理员勾选，
  `TODO.md` 与 `ROADMAP.md` 里的该条目移除（保留本 ADR 记录，避免以后又被重新加入排期）。
- 理由：
  1. 报名名单 + 统计 + CSV 导出已经覆盖「谁参加、来了多少人」的报账需求，签到是**第二套数据源**；
  2. 签到天然要求「活动现场实时操作」，与机器人被动响应模型不匹配（要额外做时间窗、核销、补签）；
  3. QQ 官方没有扫码 / 定位类能力，最省事的「私信一键签到」可被代签，防伪强度与实现成本不成正比。
- 影响：`TODO.md`（C4 移除，仅留取消说明）、`ROADMAP.md`、`README.md`；
  真机清单不需要新增验证项。已实现的活动能力（含 `mentionAll` 能力边界）不受影响。

## ADR-0045：`@全体` 能力边界与群内 @全体 的短路处理（§B3）

- 状态：已采纳（0.15.1）；其中「出站无法 @全体」由 ADR-0092 取代
- 背景：真机抓包（R1）确认群里别人发「@全体成员」在事件里的原文是 **`<@all> `**（`@everyone` 则是
  `@everyone`）。它会被原有的 `stripBotMention` 当成「@机器人」剥掉，只剩空内容，
  于是被当成「空 @机器人」**回一张常用菜单** —— 群里任何人 @全体 都会触发机器人抢答。
- 决策：
  1. **入站**：开头的 `@全体` 标记（`<@all>` / `<@!all>` / `@everyone` / `@全体成员` / `@所有人` 等）
     一律无条件剥离；**整条只有 @全体、没有正文**时判为群广播，`mapGroupMessage` 直接返回 `null`
     （不回复、不送关键词审核、不写审计、不处罚）。带正文的照常审核，`<@all> /menu` 照常执行；
  2. **出站**：机器人**无法 @全体** —— 现场穷举 8 种写法（含官方入站原文形态 `<@all>` 的卡片与纯文本、
     纯文本 `@everyone`）**全部提醒不到任何人**；因此活动 `mentionAll on` 只提示操作者手动 @ 一条，
     不假装能 @（配置卡与 `/help activity` 均如实写明）。
- 理由：入站短路是修复「抢答」的最小改动，且 `@全体` 本身没有正文可审核；
  出站能力边界经实测确认，写进文档可避免重复试错。
- 影响：`src/adapters/qqOfficialEventMapper.ts`（`stripBotMention` / `isAtAllBroadcast` / 探测日志）、
  `src/services/commands/testCommands.ts` 与 `support.ts`（`/testat all` 候选扩到 8 条）、
  `TODO.md`（B3 完成、C9 记录能力边界）、真机清单 R1 / R16 / R17。

## ADR-0046：群内处罚卡去规则/去原文，原文改为可选短期落库（§B7 / §B8）

- 状态：已采纳（2026-09-26）
- 背景：真机跑批（R16）暴露两件事——① 群内的关键词命中卡写着命中的具体关键词 / 正则，
  等于把**规则内容本身**贴进群里（规则一旦公开就失去拦截意义）；② 点「我要申诉」时如果私信发不出去
  （沙箱 / 从没私聊过机器人），引导卡送不达 → 申诉直接丢失（日志 `appeal:new_no_card`）；
  ③ 处罚 / 申诉卡片上没有原文，审核员无法判断申诉是否成立。
- 决策（用户逐条确认）：
  1. **群内卡片**（标题由「关键词命中」改为「**处罚通知**」）只保留 `@当事人 + 处理动作 + 群规则文案`：
     **不写命中的具体规则**（关键词 / 正则都算隐私），**不写「命中群规则」这类触发行**，**不带原文**；
  2. **原文改为可选落库**：本群 `rawMessageRetentionDays > 0`（`RAW_MESSAGE_RETENTION_DAYS`，默认 `0` = 不落库）时，
     把**触发处罚的那条消息**压成单行、截断 ≤200 字写进 `punishment_records.message_excerpt`；
     到期由 `RetentionService` **只清原文、保留处罚记录**（该配置从"形同虚设"变成真正生效）；
  3. **原文只出现在私信卡片**：处罚通知（审核员）、我要申诉引导、申诉已提交回执、申诉通知（审核员）
     ——统一渲染 `**原文**：…`，未保留时显示「（未保留原文）」；
  4. **申诉卡片补按钮**：我要申诉引导卡 = 「**直接提交**」（**回调**，一键建无理由单）+
     「写理由提交」（指令按钮，预填 `/appeal #码 `）；申诉已提交回执 = 「补充理由」；
     私信卡片的按钮开关改看 **user** 目标的键盘可用性（此前误用群目标，群键盘被拒会连累私信卡片）。
     **主按钮必须是回调**：被禁言的当事人点指令按钮会被 QQ 客户端拦住（PC 端弹「禁言中，请解禁后再试」），
     回调不经过客户端发送，因此禁言状态下依旧可用；
     **当事人卡片不放审核员按钮**：`cb:punish:view` 要求审核员及以上，当事人点了只会得到「无权限操作」，
     所以我要申诉 / 申诉已提交两张卡都不再出现「查看处罚」；
  5. **申诉降级**：点「我要申诉」而私信发不出去时，**不再丢单** —— 直接按「无理由」建单并照常通知审核员，
     群里只回一条**不含申诉内容**的提示（与 `/whois` 私信失败的口径一致）；
  6. **原文渲染格式**：放在**标题下第一段**，标签行 + Markdown 引用段落（`原文：` / `> 违规内容全文`），
     未保留时只给一行「（未保留原文）」；引用块**后面必须补空行**，否则 Markdown 会把后续字段
     当成引用块的懒惰延续（真机踩过）。
  7. **禁言约束（真机结论）**：成员被禁言时，**群里的任何按钮都点不动、指令按钮也发不出去**
     （QQ 客户端直接拦，PC 端提示「禁言中，请解禁后再试」）。因此：
     - 群内「处罚通知」卡的 footer 必须给出**私聊申诉**的等价指令
       （「点击下方按钮或私聊机器人发送 `/appeal #短码 <理由>` 即可申诉」）——
       这是 v2「卡片不写指令」的明确例外，因为对应按钮在该状态下不可用；能点按钮的人照旧一键进引导卡；
     - 当事人私信卡片的按钮**不带** `permission.specifyUserIds`（跨群 / 单聊 openid 归属不一致时
       客户端会判「无权限操作」），鉴权全部留在服务端；群内广播卡保留该限制，避免别人替当事人点。
- 理由：规则内容与原文都属隐私，群里可见范围不可控；审核员需要原文才能判断申诉；
  申诉是用户的正式诉求，不能因为"发不出引导卡"就静默丢弃。
- 影响：`src/db/schema.ts`（新列）与 `src/db/migrate.ts`（老库补列，容忍"列已存在"）、
  `punishmentRepository` / `punishments`（`messageExcerpt` + `clearMessageExcerptsBefore`）、
  `retention.ts`（新增 `messageExcerptsCleared`）、`messageGuard.sendWarning`（改名 + 去规则/原文）、
  `moderationCards`（4 张私信卡 + `excerptLine`）、`moderationNotifier`（user 键盘标志）、
  `appealCommands`（降级建单）；文档见 COMMANDS / CONFIGURATION / DATA-COMPLIANCE / SECURITY / ARCHITECTURE。

## ADR-0047：申诉派发「管理员全通知 + 审核员轮单」，并补齐处理闭环（§B8）

- 状态：已采纳（2026-09-26）
- 背景：真机跑批暴露申诉闭环四处缺口 —— ① 申诉通知一次推给**所有**订阅者，打扰面过大，
  且**一个人处理完其他人不知道**（重复处理）；② 被处罚人可以**无限次提交**申诉骚扰审核员；
  ③ 通过 / 驳回**不通知申诉人**；④ 私信引导卡的「写理由提交」是指令按钮（`enter: true`），
  客户端点击即发送，用户**没机会补理由**。
- 决策（用户逐条确认）：
  1. **派发模型**：申诉**默认通知所有管理员**（群管理员 / 本群超管 / 全局超管），
     **审核员之间轮单** —— 按订阅顺序一次只通知一位（群内游标让连续几条申诉落到不同人）；
     超过 `APPEAL_HOLD_MINUTES`（默认 15 分钟）未处理，由新增的 `AppealWatcher`
     （`APPEAL_FORWARD_INTERVAL_MS`，默认 60s）转给下一位；轮完一圈不再无限转派。
     值乘：管理员是"必须有人知道"的兜底，审核员轮单控制打扰面；
  2. **防刷单**：只要存在**待处理**申诉，`/appeal`、群内「我要申诉」、私信「直接提交」
     三条路径都只回「已有待处理申诉 #短码」，等审核员给出结果后才能再提交；
  3. **闭环通知**：通过 / 驳回都私信通知**申诉人本人**；处理完成后给**其他订阅者**发一张
     「申诉已处理（由 X 通过/驳回）」同步卡（去重键 `appeal-done:<id>`，处理人不重复收）；
  4. **写理由按钮不自动发送**：`CardButton.fillOnly`（官方 `enter: false`）让「写理由提交」/「补充理由」
     只把 `/appeal #短码 ` 填进输入框；需要"一键提交"的走**回调**（不受禁言限制）。
- 理由：通知面 ÷ 值班轮转 = 既保证有人处理、又不全员打扰；状态机（待处理 → 已处理）是防刷单的天然闸门；
  申诉人收到结果才算闭环；`enter: false` 是官方提供的唯一"只填入不发送"能力。
- 影响：`moderationNotifier.ts`（`appealAudience` / `nextModerator` / `forwardAppealIfStale` /
  `notifyAppealHandled` / `notifyAppealDecision`）、新增 `appealWatcher.ts` 与 `config.ts` 两个环境变量、
  `notifications.pushToSubscribers({ recipients })`、`cardTemplate.fillOnly`、`appealCommands.ts`
  （重复提交拦截与结果通知）、`moderationCards.ts`（结果卡与同步卡）。验收：**J68**。

## ADR-0048：违规处理改为五选多选，拉黑不连坐踢出（§B2）

- 状态：已采纳（0.16.0，2026-09-26）
- 背景：重构前「违规处理」是**单选枚举** `keywordPunish`（`none` / `mute` / `kick` / `kick_blacklist`）
  外加一个独立的 `keywordRecall` 布尔 —— 想「先撤回再禁言」得改两个字段，想「踢出 + 拉黑」只能选
  绑定死的 `kick_blacklist`（还顺带踢人）；用户要求改成**多选**。
- 决策（用户逐条确认）：
  1. **五动作多选**：`警告 / 撤回 / 禁言 / 踢出 / 拉黑` 互相独立，新字段
     `punishActions: { warn, recall, mute, kick, blacklist }`，存 `group_settings` 键值表（**老库免迁移**）；
     覆盖时**整组替换**（不逐位合并），避免「只改一个开关」把别的动作带偏；
  2. **执行顺序固定**：撤回 → 禁言 → 踢出 → 拉黑 → 警告；每个动作**尽力而为**，
     单个失败不影响其它动作，`detail` 里带 `_failed` 后缀，全部失败时审计状态为 `pending`；
     规则自带的动作（静态规则的 `Mute` / `Kick` / `Recall`）与群配置取**并集**；
  3. **拉黑不自动踢**：只落本地黑名单（入群审批最高优先级拒绝）+ 调官方群拉黑；
     官方接口要求目标不在群中，人在群里时该调用会失败 —— 只记日志，本地拦截照旧生效
     （`BlacklistService.add({ kick: false })`）；
  4. **旧字段与旧指令删除**：`/rules set keywordRecall`、`/rules set keywordPunish` 不再支持；
     但**老库自动换算**（`punishActionsFromLegacy`）：`kick_blacklist` → 踢出 + 拉黑、`mute` → 禁言、
     `kick` → 踢出、`recall` → 撤回，警告默认开；
  5. **卡片交互**：违规处理子卡 = 5 个开关（`警告 开` / `撤回 关` …）+ 禁言时长快捷值 + 恢复继承 + 返回，
     点开关走回调 `cb:rules:punishToggle` 并回同一张子卡；指令入口 `/rules set punish 警告,撤回,禁言`。
- 理由：动作本来就是正交的（要不要撤回、要不要禁言…），枚举把组合关系写死既难用又难扩展；
  多选 + 固定顺序让语义可预测；拉黑连坐踢出属于"用户没要求却发生的副作用"，而本地黑名单已经能拦住
  该用户再次入群，官方拉黑的失败不该影响拦截效果。
- 影响：`groupConfigCore.ts`（`PunishActions` / 默认值 / 归一化 / 旧字段换算 / 字段清单）、
  `groupConfig.ts`（生效配置合并）、`messageGuard.ts`（五动作独立执行 + 黑名单依赖）、
  `blacklist.ts`（`add({ kick:false })`）、`ruleCommands.ts`（多选面板 + `punishToggle` 回调）、
  `support.ts`（`parsePunishActions` / 字段标签 / 帮助文本）、`runtime.ts`（装配黑名单 + 回调路由）。
  验收：**J69**；文档：COMMANDS / CONFIGURATION / ACCEPTANCE / REAL-MACHINE-RUN。

## ADR-0049：Webhook 事件通道（`EVENT_MODE`，Fastify + Ed25519 验签）（§D5）

- 状态：已采纳（0.17.0，2026-09-26）
- 背景：此前只有官方 WebSocket 长连接一条事件通道（`QQOfficialGateway`），
  平台侧若要求 HTTP 回调（或部署环境只给公网 HTTPS 入站、不便于长连接）就没有接入方式；
  `TODO.md` D5 早已记录「当前代码没有任何 webhook 实现」。
- 决策：
  1. **通道二选一**：新增 `EVENT_MODE=websocket|webhook`（默认 `websocket`，不改变既有部署），
     启动时装配对应适配器 —— 两条同时开会把同一条事件消费两次；
  2. **复用同一套事件链**：`WebhookEventGateway` 实现既有 `EventGateway` 接口，
     内部用 `QQOfficialEventMapper` 把 `t`（事件类型）+ `d`（事件体）映射成内部 `QQEvent`，
     交给同一个 `eventRouter`；按钮回调的 `PUT /interactions/{id}` 是 REST，与通道无关，照旧可用；
  3. **Ed25519 验签（fail-closed）**：请求头 `X-Signature-Ed25519` / `X-Signature-Timestamp`，
     签名内容 = `timestamp + rawBody`（所以注册了自定义 content-type parser 保留原始 body），
     验签失败一律 401；`op=13` 的 URL 校验握手（平台不签名）用私钥对 `event_ts + plain_token` 回签；
  4. **密钥派生**：`WEBHOOK_SECRET`（留空或写 `WEBHOOK_SECRET=` 都回落到机器人密钥 `QQ_BOT_CLIENT_SECRET`，
     空字符串不能「卡住」回落）按**官方《安全和授权》**的算法派生，并在日志里写 `seedSource` 便于联调：
     1. **默认 `auto` = 官方算法**：把 Bot Secret **按字节 repeat 翻倍**到不少于 32 字节，取前 32 字节作 Ed25519 种子
        （官方 Demo：secret `naOC0ocQE3shWLAfffVLB1rhYPG7` → seed `naOC0ocQE3shWLAfffVLB1rhYPG7naOC`，
        `test/webhookSignature.test.ts` 用官方给出的 32 字节公钥逐字节比对，日志记 `seed-repeat`）；
     2. `WEBHOOK_KEY_DERIVATION=hex`：十六进制解码取前 32 字节（不足则右侧补零，记 `hex-pad`）——逃生舱；
     3. `WEBHOOK_KEY_DERIVATION=sha256`：`sha256(secret)` 作种子 —— 逃生舱（平台侧额外哈希时才对）。
     ⚠️ **真机踩过两轮**：① 最初按「十六进制解码」实现，32 位机器人密钥（非十六进制）走进 `sha256` 兜底，
     平台保存回调地址时报「签名校验不通过」；② 只改成「正好 32 字节用原始字节」还不够 ——
     官方规则对**短于 32 字节的密钥也要 repeat 补齐**，且对超过 32 字节的密钥取前 32 字节。
     官方 Demo 向量进测试后，这类偏差不会再溜过去。
  5. **签名内容**：事件回调是 `X-Signature-Timestamp + HTTP Body`（官方已写明）；
     `op=13` 校验握手是 `event_ts + plain_token`（官方页面没写全，留 `WEBHOOK_SIGN_CONTENT=token_ts` 备选）。
  6. **先回 ACK、再串行处理**：回调里先返回 `{op:12,d:{}}`，事件进队列按接收顺序串行处理，
     避免我们发卡片耗时导致平台超时重推、进而重复处理；单条事件抛错只记日志，不影响后续；
  7. **HTTP 实现用 Fastify**（用户选择）：顺带为 Phase 2 的 Web 后台（登录鉴权 / 管理 API）打底。
- 理由：Webhook 是「平台推给我们」的模型，必须自己兜住验签与 ACK 超时；把协议差异关在一个适配器里，
  事件处理链、路由、卡片、命令都不需要知道事件是从哪条通道来的。
- 影响：新增 `src/adapters/webhookEventGateway.ts`、`src/adapters/qqWebhookSignature.ts`、
  依赖 `fastify`、`config.ts`（`EVENT_MODE` / `WEBHOOK_*` 五个设置）、`main.ts`（按模式装配 + 启动日志）。
  测试：`test/webhookSignature.test.ts`（派生/自签自验/篡改拒绝/握手）、
  `test/webhookGateway.test.ts`（真实端口 + 签名请求：握手、分发、401、400、乱序容错）、
  `test/config.test.ts`（五个设置与回落）。
  **已按官方文档核对**：`X-Signature-Ed25519` / `X-Signature-Timestamp` 头名、`timestamp + body` 拼接顺序、
  hex 签名（含末字节高 3 位为 0 的额外校验）、Bot Secret 的 repeat 派生算法（含官方 Demo 公钥向量）。
  **仍需真机核对**：回调体字段名、ACK 响应体 `{op:12,d:{}}`、`op=13` 握手的拼接顺序 ——
  联调时看日志 `webhook gateway listening`（`seedSource`）与 `webhook url validation answered` 即可定位。

## ADR-0050：权限等级数值化，并拆成「群内 / 平台」两轴（§H1 / §H2）

- 状态：已发布（0.19.0）
- 背景：等级原先是**一张按名次排序的表**（`LEVEL_RANK` + 布尔便捷方法），而且两个轴混在一起
  （全局超管与本群超管共用同一串数字）。做通知中心时暴露出三类问题：
  ① 「全局角色不该压过本群超管」这类语义，混轴的模型解释不了；
  ② 卡片/帮助要按数值门槛决定显示，混轴只能靠特判；
  ③ 全仓曾有 159 处手写权限组合（`isSuperAdmin() || hasAnyGroupRole(...)`），
  同一件事在不同文件写法不同 —— 通知订阅与推送判定就漂移过（「订阅成功却永远收不到」）。
- 决策：
  1. **数值即等级**，两轴分离：群内 `-1 拉黑 / 0 未绑定 / 110 群成员 / 120 审核员 / 130 群管理员 / 140 本群超管`；
     平台 `210 平台用户 / 220 全局审核员 / 230 全局管理员 / 240 全局超管`；`PLATFORM_OFFSET = 100`、`PLATFORM_LEVEL_MIN = 200`；
  2. **类型上分流**：`GroupLevel` 用字面量联合、`PlatformLevel` 用带品牌（branded）的 200..299，
     传错轴**编译期**就报错；运行期 `meetsGlobal` 再挡一层（防止越过类型系统的调用）；
  3. **跨轴折算固定 `-100`**：群内生效档 = `max(群内档, 平台档 - 100)`，
     因此平台角色**压不过**本群超管（240 → 140、220 → 120）；平台级判定**不折算**；
  4. 判定只有三个入口：`meetsInGroup` / `meetsGlobal` / `meetsAnywhere`（「任一群」语义），
     命令层禁止再写 `isSuperAdmin() || …`；
  5. `-1 拉黑` **只作门槛档位**（例如「谁都能订/收」的活动通知），不改变黑名单用户的实际拦截行为；
  6. 全仓 102 处判定统一改走三个入口，**权限行为保持不变**（唯一可见变化是 `/myperm` 等文案改印中文档位名）。
- 理由：单一事实来源 + 编译期防错，比「改一处、漏三处」的组合表达式可靠；档位留间隙（110/120/130）
  便于以后插档（如 115 值班审核员）而不破坏既有数值。
- 影响：`src/core/enums.ts`（数值表 + 品牌类型 + `describeLevel`）、`src/services/permissions.ts`（三个入口 + 兼容层）、
  23 个文件 102 处调用点；`permissions.ts` 的旧便捷方法（`hasAtLeast` / `canManageRules` …）保留但不再被命令层调用。
  文档：`TODO.md` 的 H1/H2 清单、`CHANGELOG` 的「变更」。

## ADR-0051：通知中心——话题订阅、全局门槛、退订墓碑、仅群内迎新（§H3–§H6）

- 状态：已发布（0.19.0）
- 背景：原先只有三个**频道**（join / punish / activity），订阅存 `notification_subscriptions`（键 `频道:范围`），
  「谁能收」的判定写在推送与订阅两处（容易漂移）；同时机器人入群/退群、好友变动、新成员、未处理事件
  是**硬编码私信全部超管** —— 不能退订、也不能只收其中一类。
- 决策：
  1. 概念从「频道」升级为**话题**：`join / punish / activity / bot_join / bot_leave / friend / member_join / unknown_event`；
     前三个名字不变，老订阅行继续有效（存储键仍是 `话题:范围`）；
  2. 每个话题一个**全局门槛**，存 `group_settings` 的 `__default__` 行键 `notifyTopicLevels`（JSON map），
     改一次全群生效；缺键 / 坏 JSON / 非法值逐项回落默认（入群 130、处罚与申诉 120、活动 -1、事件类 240）。
     **不放进 `GroupConfigStore`**：那会把它变成「每群可覆盖」的规则字段，与「全局一套」矛盾；
  3. 判定唯一入口 `meetsNotifyLevel(level, scope)`：`<= 0` 放行、`>= 200` 走平台轴、其余走群内轴
     （具体群按该群折算；「全部群」= 全局超管或任一群够档）；**推送与订阅共用它**；
  4. 事件类话题走订阅：`topicSubscribers(topic)` = 订阅了「全部群」且够门槛的人；
     **变动类事件每次都通知**（机器人入/退群、好友增删、群成员加入），真正未知的类型保持「每类型一次」；
  5. 超管专属话题（门槛 >= 200）**默认开**：启动时为现有全局超管种订阅行；
     退订写**墓碑** `group_settings.__default__.notifyOptOut`（否则重启会被重新种上，等于退不掉），重新订阅清墓碑；
  6. 每张私信通知卡底部统一带「取消订阅此通知」：按该卡话题 + **实际投递范围**退订，
     回执卡附「重新订阅」防误点；键盘已满 5 行时宁可不加（`appendKeyboardRow` 的兜底）；
  7. 迎新**仅群内**（用户确认）：新成员加入时先走纯文本通道 @、再补一张欢迎卡，两条都失败只记日志；不做私信欢迎。
- 理由：把「谁能收」收敛成一份判据 + 一份全局门槛，杜绝订阅/推送漂移；默认开 + 墓碑让超管既开箱即用、又真的能退订；
  话题化让「机器人被移出群」这类运维事件也能按需订阅，而不是无条件打扰所有超管。
- 影响：新增 `src/services/notifyTopics.ts`、`src/services/welcome.ts`；改动 `notifications.ts`、`commands/notifyCommands.ts`、
  `activityNotifications.ts`、`cardTemplate.ts`（`appendKeyboardRow`）、`runtime.ts`（启动装载 + 种子 + flush）、
  `main.ts`（事件 → 话题映射、迎新）、`adapters/qqOfficialEventMapper.ts`（变动类事件不做类型去重）、
  `groupConfigCore.ts` / `groupConfig.ts`（`welcomeEnabled` / `welcomeMessage`）、`commands/ruleCommands.ts`（迎新子卡）、
  `commands/support.ts`（`parseRuleSetting` / 字段白名单 / 字段名）。
  测试：`test/notifyTopics.test.ts`、`test/welcome.test.ts`、`test/unknownEvent.test.ts`、`test/commands/notify.test.ts`、
  `test/activityNotifications.test.ts`。
  **能力边界**：真机上纯文本 `content` 与 Markdown 卡片的 `<@!openid>` 谁生效与客户端版本有关，所以迎新两条通道都发；
  ~~个人提醒类活动私信（候补/名额/变更）没有退订按钮（那条路径拿不到群号，塞范围会退错群）。~~
  **修订（`[Unreleased]`，H8-2）**：个人提醒类活动私信（递补成功 / 活动变更 / 活动取消）现在也带
  「取消订阅」——`notifyParticipants` 传入活动发布群，退订范围按**实际投递范围**算
  （订的是「全部群」就退「全部群」，复用 `NotificationService.scopeForDelivery`）。

## ADR-0052：统一计时任务（一个扫描周期）+ 发现新版本自动重启

- 状态：已发布（0.21.0）
- 背景：① 三个周期任务（保留清理、活动提醒、申诉超时轮转）各自持有 `setTimeout` 链，
  `start/stop/错误处理` 是三份重复代码，新增周期检查还要再抄一份；
  ② 待审批申请的 TTL 过期挂在 24 小时的保留清理里，最坏情况下僵尸申请要在 `/pending` 里挂一天；
  ③ CD 是 FTP 逐文件上传，**部署完成后进程不会自动重启**，每次都要人工登服务器操作。
- 决策：
  1. 新增 `TickScheduler`：**全项目只跑一个定时器**，周期由 `SCAN_INTERVAL_MS` 决定
     （默认 60 秒；`0` = 关闭所有周期任务，作为统一总开关）；
  2. 周期任务改成「注册到 tick」的纯 runner（只保留 `runOnce()`），各自声明 `minIntervalMs`
     （自己的节拍：保留清理 24h、提醒与申诉轮转按各自配置），是否到点由调度器判断；
  3. 一轮内**串行**执行（避免同时打数据库）；单任务抛错只记日志、不影响其它任务；
     **上一轮没跑完时这一轮跳过**（overrun 保护，不排队、不叠加）；
  4. 「待审批申请 TTL 过期」拆出来，注册成**每轮都跑**的轻量任务（纯内存 `expireStalePending`），
     retention 只负责数据库清理；
  5. **部署监测**：以「磁盘 `package.json` 版本 ≠ 进程启动时固化的版本」为信号
     （`appVersion()` 读磁盘会随部署变化，所以启动时必须 `captureRunningVersion()` 固化），
     并要求**连续 3 轮稳定**才认定上传完成；随后私信全部全局超管一张卡：
     当前 → 新版本、计划重启时间，以及「**取消自动重启** / **立即重启**」两个按钮；
     *（2026-09-29 调整：改成**检测到就提醒**、不再等连续 3 轮 —— 通知之后本来就有宽限期兜着，
     上传没完点「取消自动重启」即可；靠连续几轮猜「传完没完」只是把提醒往后拖。`stableChecks`
     选项保留，显式要求连续多轮时才用。）*
  6. 宽限期默认 60 分钟（`DEPLOY_RESTART_DELAY_MINUTES`），到点走 `/restart` 的**同一套自我重启**；
     *（2026-09-29 调整：默认宽限期 60 → **10 分钟**，与上面「检测到就提醒」配套 ——
     提醒提前、缓冲变短，仍可在卡上点「取消自动重启」或「立即重启」。）*
     取消后**同一目标版本不再提醒**（版本再变才重新提醒）；磁盘版本回落 → 清除待重启状态；
     自动重启未被受理 → 保留状态、延后 5 分钟重试并私信超管；
  7. 重启回执区分原因：`manual` 发给发起人，`deploy` 发给**全部全局超管**（写明旧版本 → 新版本）。
- 理由：把「什么时候该跑」收敛成一份调度逻辑 + 一个配置，新增周期检查只是再 `register` 一项；
  部署信号必须用「启动时固化 + 稳定滑窗」，否则「磁盘版本」会在部署瞬间追平运行版本而永远不触发，
  或者在上传中途就当成新版；宽限期 + 取消按钮让自动重启可被人工拦下。
- 影响：新增 `src/services/tickScheduler.ts`、`src/services/deployWatcher.ts`、`src/services/commands/deployCommands.ts`；
  改动 `retention.ts` / `activityReminder.ts` / `appealWatcher.ts`（去掉各自的定时器）、`config.ts`
  （`SCAN_INTERVAL_MS` / `AUTO_RESTART_ON_DEPLOY` / `DEPLOY_RESTART_DELAY_MINUTES` / `DEPLOY_CHECK_INTERVAL_MS`）、
  `runtime.ts`（`deploy` 控制面 + `restart.request` 带 `reason`/`targetVersion`）、`main.ts`（注册所有任务 + 部署监测接线）、
  `restartNotice.ts`（部署回执）。测试：`test/tickScheduler.test.ts`、`test/deployWatcher.test.ts`、
  `test/commands/deploy.test.ts`。
  **能力边界**：部署监测要求**工作目录 = FTP 上传目标目录**；自我重启不解决「服务器重启后自恢复」，
  长期部署仍建议 docker compose（`restart: unless-stopped`）或 systemd（`Restart=always`）。

## ADR-0053：老格式数据用一次性 `/migrate` 转换，主体代码不再兼容

- 状态：已发布（0.22.0）
- 背景：库里散布着四类老格式数据：`group_settings` 的裸字符串值、`keywordPunish` + `keywordRecall`
  老处罚字段、四位年份（`2022`）、含小写字母的短码与活动码。兼容分支写在**业务读取路径**上
  （`GroupConfigStore.get()` 折算老处罚字段、`parseSettingValue` 回落裸字符串、`checkEligibility`
  匹配四位年级、`load()` 里重生成短码），每次读取都要执行一遍，而且「库里到底是什么格式」永远说不清。
- 决策：
  1. 新增一次性迁移命令 `/migrate`（**仅全局超管、只在私信执行**）：先出**只读预览卡**列出各项待改写条数，
     点「开始迁移」并过 modal 二次确认才改写；结果写审计（平台级动作，`groupId = ""`）；
  2. 迁移四类目标：裸字符串值补 JSON 编码、老处罚字段折算成 `punishActions` 并删掉老键、
     四位年份收敛成两位（群规则年级名单 / 个人资料 / 活动报名限制）、含小写的短码与活动码重新生成；
  3. **幂等**：改写后再次扫描即为 0 条，重复执行不会重复改写；
  4. 迁移完成后立刻重载内存态（配置 / 个人资料 / 短码 / 活动），旧值不会残留在内存里；
  5. 同时删掉读取路径上的全部兼容分支，`load()` 不再自动改写数据（ADR-0039 第 1、3 条的启动期收敛由本 ADR 取代）；
  6. 顺带删除同一批旧写法：`permissions.ts` 的 7 个语义别名（`hasAtLeast` / `meets` / `canApproveJoin` / `canManageRules` /
     `canReviewContent` / `canExportData` / `hasAnyGroupRole`）、`menu.ts` 的 `sys` 层级（与常用菜单重复）、
     `KeywordPunish` 枚举与规则字段表里的旧字段标签。
- 理由：老格式只存在于升级前的库里，一次性转换比「每次读取都折算」更简单、更容易验证，
  也让后续代码只面对一种数据格式；预览 + 确认 + 审计让不可逆的数据改写可被复核；
  换码会让已发出的旧短码 / 活动码失效，这一点写在预览卡与 `/help migrate` 里。
- 影响：新增 `src/services/dataMigration.ts`、`src/services/commands/migrateCommands.ts`（`runtime.ts` 接线 + 重载内存态）；
  改动 `groupConfigCore.ts`（删老字段、折算函数与裸字符串回落）、`groupConfig.ts`、`userProfiles.ts`、`activity.ts`、
  `shortCodes.ts`、`permissions.ts`、`menu.ts`、`enums.ts`、`commands/support.ts`、`helpTopics.ts`。
  测试：`test/dataMigration.test.ts`、`test/commands/migrate.test.ts`；
  `test/groupSettings.test.ts`、`test/activity.test.ts`、`test/shortCodes.test.ts`、`test/menu.test.ts`、
  `test/permissions.test.ts`、`test/fullPersistence.integration.test.ts` 改为断言新口径。
  **能力边界**：迁移必须先于业务读取（升级到本版本后先跑一次 `/migrate`，否则老格式数据会被跳过、不生效）；
  换码后旧短码立即失效，用户需重新从卡片或列表获取。

## ADR-0054：官方字段上限由 `cardTemplate` 统一裁剪兜底（整条 payload 会被判非法）

- 状态：已实现（已发版，见 CHANGELOG）
- 背景：真机反馈「`/migrate` 预览卡一个按钮都没有，其它卡的按钮都正常」。最初误判为
  「客户端不支持官方 `action.modal`，不认这个字段就把整块键盘丢掉」；逐条量过仓库里全部 12 处弹窗
  文案后否定了这个推断——**只有** `/migrate` 那一条是 49 字，超过官方 `action.modal.content`
  的 **40 字上限**，其余 11 处都在 7–35 字之间、全部合规。官方对整条消息做校验，**单个字段超限
  就整条拒收**，表现就是卡片正文照发、**整块键盘（含「指令帮助」）消失**——这正好解释了
  「为什么只有这张卡异常」。
- 决策：
  1. 官方字段上限集中在 `cardTemplate` 兜底：新增 `clampModal`，按 `CARD_MODAL_CONTENT_MAX = 40`、
     `CARD_MODAL_ACTION_MAX = 4` 截短（截断处补 `…`），并在裁剪时打 warn；
  2. `/migrate` 的确认**仍然用官方弹窗**，只把文案从 49 字压到 21 字
     （`确认迁移？会改写老格式数据，请确认已备份。`）；文本兜底 `/migrate run` / `/migrate check` 保留；
  3. 上限常量与官方字段说明保持同一处来源（`src/adapters/qqOfficialTypes.ts` 的 `KeyboardModal`）。
- 理由：卡片渲染是**一次性提交**的 payload，宁可降级（弹窗文案变短）也不能整体失败；
  裁剪时打 warn，让「文案写长」在日志里可见，而不是静默丢按钮。此前把「弹窗」当成风险源、
  急于泛化成「modal 一律丢键盘」，方向就错了——真凶是长度，不是字段本身。
  （中途曾把确认改成不依赖弹窗的两步确认卡，但确认方式本就是「官方弹窗 + 一键」更顺手，
  文案压到限额内即可，故又改回弹窗确认。）
- 影响：`src/services/cardTemplate.ts`（`clampModal` + 两个上限常量 + warn）、
  `src/services/commands/migrateCommands.ts`（`confirmMigrateModal` 文案压到 21 字、
  预览卡「开始迁移」带弹窗直接 `cb:migrate:run`）；
  测试 `test/cardTemplate.test.ts` 新增回归：49 字正文 → 截到 40 字且键盘按钮完好，
  确认 / 取消超 4 字同样裁剪；`test/commands/migrate.test.ts` 断言弹窗文案 ≤40 字。
  **能力边界**：裁剪只保证「不整条失败」，不保证截断后的语义完整——文案仍应写在限额内。
  同一条经验对其它官方字段同样成立：payload 是整体校验的，任何单字段超限都可能让整块键盘消失。

## ADR-0055：部署监测以「构建指纹」判定是否真的换了代码（版本号只用于文案）

- 状态：已实现（已发版，见 CHANGELOG）
- 背景：真机报「版本更新立即重启后，10 分钟还是会再重启一次」——**一次部署跳两次**。
  原判据是 ADR-0052 第 5 条：「磁盘 `package.json` 版本 ≠ 进程启动时固化的版本」。
  CD 是 FTP 逐文件上传、没有「传完」信号，`package.json` 只是上传序列里的一个文件，
  进程完全可能在「新代码已落地、`package.json` 还没落地」的窗口里启动（上传途中重启、
  上传没完就手动重启、或重启恰好与上传交错）；这种进程**加载的已经是最新产物**，
  可随后落地的版本号仍被当成一次新部署 → 宽限期到点又白跳一次重启。
  只看版本号无法区分「我启动时还没拿到新代码」与「我启动时已经拿到新代码，只是版本号文件晚到」。
- 决策：
  1. 新增 `distFingerprint()`（`core/buildInfo.ts`）：对 `dist/` 全部文件按
     「相对路径 + 文件内容 sha1」合成一个指纹（**不看 mtime** —— CD 重传同内容会改 mtime，
     那是假信号；也不含 `package.json` / `pnpm-lock.yaml`，否则版本号文件本身又成了判据）；
  2. `DeployWatcher` 增加 `fingerprint` / `bootFingerprint`：版本号变了**且指纹也变了**
     才走原流程（通知 + 宽限期 + 自动重启）；指纹与启动时一致 → 记一条 info、清掉待重启状态，
     **不通知也不重启**。指纹随后变化（上传还在继续）仍然照常触发；
  3. 判据不可用（源码直跑 `pnpm dev`、`dist/` 缺失或读不通、启动时就没取到指纹）时
     **退回纯版本号判据**：宁可多提醒一次，也不能因为拿不到指纹而漏掉真部署；
  4. 触发条件里「版本号必须变」保留（CD 的口径就是版本号驱动），指纹只做**否决**，
     不做「同版本号也要重启」的扩权。
- 理由：判断「该不该重启」的正确问题是**产物内容有没有换**，版本号只是 CD 跑过的标记。
  指纹把两者分开后，ADR-0052 的宽限期语义不变（仍兜「上传传一半」），但不再有
  「上传窗口里启动 → 白跳一次」这条假信号。用内容哈希而不是文件列表/mtime，
  是因为 CD 会重传同样内容（mtime 变、内容不变）也会跳过同样内容（列表可能不变、内容变了）。
- 影响：`src/core/buildInfo.ts`（`DIST_DIR` 常量与 `distFingerprint`）、
  `src/services/distSnapshot.ts`（复用同一份 `DIST_DIR`）、`src/services/deployWatcher.ts`
  （两个新选项 + 指纹否决分支）、`src/main.ts`（与 `captureRunningVersion()` 同处固化启动指纹）、
  `src/services/helpTopics.ts`（`/help restart` 文案）。
  测试：`test/buildInfo.test.ts`（同内容同指纹 / 改内容与增删文件都变 / 目录缺失与空目录返回
  `undefined`）、`test/deployWatcher.test.ts`（指纹一致不重启 / 指纹随后变化仍触发 /
  指纹读不到与启动时无指纹都退回版本号判据）。
  **能力边界**：指纹只覆盖 `dist/`，前端 `web/dist` 变了不需要重启（从磁盘直接读）；
  指纹是一次启动只取一次的基线，进程运行期间 `dist/` 被就地改动仍会被认成新部署（符合预期）。


## ADR-0056：管理后台「展示层」与「配置页」的口径

- 状态：已实现（已发版，见 CHANGELOG）
- 背景：真机用过管理后台后反馈两条 ——「前端不友好：完整官方长码应该作为详细信息的一条，
  选择 / 交互优先出 bind 的原始 QQ / 群号，其次是短码」，以及「可配置 .env 项目」。
  此前 `/api/audit`、`/api/pending` 直接把内部 id（32 位十六进制 `group_openid` / 用户 openid、
  200+ 字符的 `join_request_id`）摊在表格里：认不出是谁、列宽被撑坏，审计还缺「操作对象」字段
  （库里明明有 `target_user_id`，映射时被丢掉了）。另一半问题是「后台能不能改配置」——
  改密钥类配置等于把线上凭据交给浏览器，风险与收益完全不成比例。
- 决策：
  1. **展示信息由服务端算一次**：新增 `AdminApiEntityRef`（`kind` / `officialId` / `label` /
     `externalId` / `shortCode`），优先级 `绑定号 → 短码 → 截断后的官方 id`；挂在
     `/api/audit`、`/api/pending`、`/api/rules`、`/api/activities` 的每一项与 `/auth/me` 的
     `groups[]` 上。前端只读 `label`，完整长码放 `officialId`（只在「详情」折叠区展示）。
     原始 id 字段（`groupId` / `userId` / `actorId`）**保留**：过滤器与写端点还要用它；
  2. **短码只查不造**：`ShortCodeService.existingCode()` 供展示路径用。`codeFor()` 会顺手造码
     并入库，读端点（例如翻一页审计）不该给一堆历史 actor 发短码、把短码表撑脏；
     拿不到码就用截断的官方 id 兜底；
  3. **审计补 `targetUserId`**：管理面自己写的审计（审批 / 拒绝）带上操作对象，
     映射层也把 `target_user_id` 透出来 —— 后台的「操作对象」列才有东西可显示；
  4. **配置页只放开「既有热改项」**：读走 `PlatformSettingsStore.list()`，写走它的
     `set()` / `clear()`（校验 → 落库 → 立即生效，与机器人 `/config` 是同一条通路），
     写审计 `admin_api:setting_update` / `admin_api:setting_clear`（理由带旧值 → 新值），
     校验失败回 400 且**不落库不写审计**；
  5. **`.env` 只读，密钥类不回传值**：`GET /api/settings` 给 `.env` 项只回「配没配」；
     形如 `*_SECRET` / `*_TOKEN` / `*_PASSWORD` / `*_KEY` 的值**永不出进程**。
     要改这些只能登服务器改文件 + 重启 —— 后台不提供「改线上密钥」的能力；
  6. **周期任务监测是平台级只读**（`GET /api/tasks`，240）：`TickScheduler.snapshot()` 只读快照，
     不触发任务、不动 `lastRun`；只读巡检进程没有调度器时回 503 而不是空列表
     （空列表会被误读成「没有任务」）。
- 理由：展示口径属于**用户看得懂**的问题，必须由服务端算一次（前端各写一套截断一定会漂移）；
  配置口径属于**风险**问题，所以「能改的」只包含本来就能热改、本来就有校验与审计的那批项，
  其余一律只读。「只查不造短码」把「读端点有副作用」这条隐患从列表页摘掉。
- 影响：`src/adminApi/entityRef.ts`（新增）、`src/adminApi/settings.ts`（新增）、
  `src/adminApi/{backend,server,permissions,main}.ts`、`src/services/shortCodes.ts`
  （`existingCode` / `existingLabel`）、`src/services/tickScheduler.ts`（`snapshot()`）、
  `src/runtime.ts` / `src/main.ts`（惰性注入调度器快照与配置存储）、
  `src/adminApi/errors.ts`（`unavailable` 503）；
  前端 `web/src/components/EntityLabel.vue`、`web/src/lib/entity.ts`、`web/src/views/*`、
  `web/src/views/SettingsView.vue`（新增）、`web/src/api/{admin,client}.ts`、`router.ts`、`App.vue`。
  测试：`test/adminApiEntityRef.test.ts`、`test/adminApiSettings.test.ts`（含**漂移守卫**：
  扫源码断言 `config.ts` / `adminApi/config.ts` 读的每个 env 键都出现在配置页的表里；
  ⚠️ ADR-0066 之后守卫扩成「读取点 ∪ `SETTING_DEFINITIONS[].envKey`」—— 热改项不再被
  `config.ts` 读到，但仍然必须在配置页看得到）、
  `test/tickScheduler.test.ts`（快照）、`test/adminApi{Backend,Server,Permissions}.test.ts`（扩写）、
  `test/webScaffold.test.ts`（端点 / 配置页 / 任务监测 / 路由表契约）。
  **能力边界**：后台仍然**不**提供指令层的写操作（拉黑 / 处罚 / 活动增删改 / 通知发送 / 重启），
  这些只在机器人里做；审计页的「操作人」过滤仍只接受完整 id（服务端按 `actorId` 精确匹配）。


## ADR-0057：CD 两段上传——`package.json` 作为「传完」标记最后落地

- 状态：已实现（已发版，见 CHANGELOG）
- 背景：ADR-0055 用「`dist/` 内容指纹」修掉了「进程在部署窗口里启动 → 白跳一次重启」，
  但审阅时被追问到点子上：**指纹只能说明「我跑的代码和磁盘上的代码是不是同一份」，它不说明
  「CD 传完了」**。FTP 逐文件上传没有完成信号，`package.json` 只是上传序列里的一个文件 ——
  只要它**早于**其它文件落地，部署监测就会在代码还没传完时看到「版本号变了」，
  于是开始计时、到点重启到**半个构建**上（宽限期够长、还能点「取消自动重启」，
  但那是让人去补机器的洞，不是协议）。
- 决策：
  1. CD 改成**两段上传**：第一段 `dist-deploy/`（`dist` / `web/dist` / `scripts` /
     `pnpm-lock.yaml` / `.env.example`），第二段 `dist-marker/`（**只有 `package.json`**）。
     两段都是同一个 FTP Action，第二段在 YAML 里排在第一段之后；
  2. 由此得到一条**协议级不变量**：服务器上的 `package.json` 版本号一变，
     代码就已经全部就位 —— 部署监测的「版本号」信号从「CD 跑过」升级成「CD 传完了」；
  3. 第二段失败 = 服务器上是「新代码 + 旧版本号」：**不重启**（旧进程继续服务，
     磁盘上的新产物留给下一次发布覆盖），job 变红让人看见，重跑一次发布即可；
  4. ADR-0055 的指纹判据**保留**：它管的是另一件事 —— 进程在「代码已落地、版本标记还没落地」
     的窗口里启动过时，不要为同一个部署再跳一次。两条一起才完整：
     **CD 保证「版本号变 = 传完」，指纹保证「已经跑着新代码就不再重启」**。
- 理由：把「上传完成」做成确定性的协议（谁最后落地谁就是标记），比在服务器侧用
  「连续 N 轮指纹不变」这类启发式猜要可靠得多 —— 后者会被 FTP 中途卡顿骗过
  （卡一下看起来就像传完了）。代价是 CD 多一次 FTP 会话，换来的是「重启前一定拿到完整构建」。
- 影响：`.github/workflows/cd-ftp.yml`（组包拆两段 + 两个上传步骤 + 摘要里写明顺序）、
  `test/workflows.test.ts`（新用例：白名单不含 `package.json`、`cp package.json dist-marker/`、
  两个 FTP 步骤且 `local-dir` 顺序为 `./dist-deploy/` → `./dist-marker/`；原白名单断言同步更新）、
  `docs/CD.md`（§3 改成两段式并说明为什么）。
  **能力边界**：本 ADR 只保证「代码先于版本标记落地」，不保证「同一个版本重复部署也会重启」
  （内容没变 → FTP 不上传 → 版本号不变 → 不重启，同版本重复部署需手动 `/restart`）；
  也不改变「重启时机由宽限期决定」这一条。

- **事故与修正（2026-10-02，v0.24.0 发布时）**：第一版实现让两段共用一个同步状态文件名
  （`.ftp-deploy-sync-state.json`，存在 `server-dir` 里）。这个 Action 的**删除动作正是由该状态文件
  驱动的**（「上次传过、这次本地没有」→ 从服务器删掉），于是两段互相把对方的文件判成该删：
  第一段删了 `package.json`，第二段（本地只有 `package.json`）删了 `dist/`、`scripts/`、`web/`、
  `pnpm-lock.yaml`。真机上确实发生了：机器人进程还活着（内存里跑 0.23.2），但磁盘上 `dist/` 没了、
  管理前台 404，而且 `scripts/respawn.mjs` 也没了 → 之后任何自我重启都会失败（`--check` 起不来，
  重启会被中止；连「回滚上一次快照」也救不了，因为那条路要先备份现场目录，而目录已经不存在）。
  修正：两段各用**自己的** `state-name`（`ftp-sync-state-code.json` / `ftp-sync-state-marker.json`），
  并显式写 `dangerous-clean-slate: false`；`test/workflows.test.ts` 增加断言 ——
  **所有 FTP 步骤必须显式声明 `state-name` 且互不相同**。
  恢复手段记录备查：用**单段上传时代的 tag**（`v0.23.2`）触发 `workflow_dispatch` ——
  那个版本的 workflow 一次传全套、不删东西，几分钟就把 `dist/` / `scripts/` / `web/dist` /
  `pnpm-lock.yaml` 补齐（本次就是这么恢复的；期间机器人一次都没重启，进程内的「待重启」因为
  版本号被写回 0.23.2 而自动清掉）。
- **后续（2026-10-04，跨形态复用）**：包化部署（ADR-0065）给 CD 加了两个新步骤、老路径退成
  `mode=files` 的应急 / 首跳通道 —— 结果**逐文件模式的 `package.json` 标记步与包模式的投递标记步
  又共用了 `ftp-sync-state-marker.json`**：0.29.1 的 Release 跑包模式 CD 时把服务器上的
  `package.json` **删了**（版本源变 `unknown`，回执写 `v0.29.0 → vunknown`）。
  修正：逐文件模式改用独立的 `ftp-sync-state-files-marker.json`，断言收紧成
  **「四个 FTP 步骤的 state-name 两两不同」**；善后是再跑一次**修好后的** `mode=files`
  把被删的根文件补回（日志 `Deleting: 0 B` + `Uploading: 1.28 kB`），真机复核 `0.29.1` + 三连
  `grep -c` `2/1/5` 通过。
  教训与 v0.24.0 那次完全相同 —— **一份状态文件只能归一个上传步骤**，换形态（包 / 逐文件）
  也要各自独立；这条从「同一轮 CD 内两段互不相同」升级为「**整个仓库的 FTP 步骤两两不同**」。
- **教训**：把「上传顺序」当成协议的一部分之前，必须先确认工具自己的状态机怎么工作 ——
  这个 Action 是**双向同步**（带「上次传了什么」的记忆），不是单向 put。


## ADR-0058：管理后台写操作与指令层**同源**，风险动作先"看得清"再做

- 状态：已实现（已发版，见 CHANGELOG；处罚 / 黑名单 / 申诉先落地，
  随后规则关键词与恢复继承、通知门槛与测试推送、别名表、活动创建与发布群绑定、
  **活动字段编辑**也落地 —— §3 的 P2 写操作全部搬完，只剩 P3 的权限授予 / 撤销）
- 背景：管理后台的只读面（ADR-0056 / ADMIN-BACKEND §3 P1）做完后，下一步是把写操作搬上来。
  写操作的风险与只读完全不是一个量级：误点一次可能把人踢出版、全局拉黑、或撤销一条处罚。
  而机器人里这套动作已经有成熟语义（谁能做、做了什么通知、连带什么后果），
  管理面**再写一遍**必然漂移。
- 决策：
  1. **一律调与指令层相同的领域服务**：处罚动作 → `PunishmentService.release/setMute/kick/blacklistUser`；
     黑名单 → `BlacklistService.add/remove`；申诉复核 → `AppealService.decide` +
     `PunishmentService.release`（通过 = 撤销处罚）+ `ModerationNotifier`（私信申诉人）；
     规则关键词与恢复继承 → `GroupConfigStore.setOverride` / `clearFields` / `removeOverride`；
     通知门槛 → `NotificationService.setTopicLevel` / `resetTopicLevels`；别名表 → `ClassAliasService`；
     活动 → `ActivityService.createActivity` / `bindGroup` / `unbindGroup`（创建即草稿并自动绑定创建群）、
     改字段 → `activitySettings.ts` 的 `resolveActivitySetting` + `applyActivitySettingValue`
     （与 `/activity set` 同一份字段表、同一套解析，连带「满员广播 / 变更私信」）。
     因此**通知话术、官方接口调用、连带效果天然一致**，管理面只多一层「入口是浏览器」；
  2. **门槛逐条与指令层对齐**：处罚动作 / 申诉复核 / 本群黑名单 = 本群审核员 120；
     `scope=global` 的黑名单 = 平台超管 240。管理 API **不**擅自抬高或降低；
  3. **连带效果照搬**：处罚动作成功后把该处罚下**待处理**的申诉判定为已通过
     （`acceptByPunishment`，响应给 `acceptedAppeals` 条数）；通过申诉 = 撤销该处罚
     （逐项撤销；**撤回消息与移出群不可逆**，文案里写明）；
  4. **不可逆动作必须二次确认**：界面上 `移出群 / 拉黑 / 解除处罚 / 驳回申诉` 都走 `ModalDialog`，
     文案写清后果（全局拉黑会把人从**所有已绑定群**移出）；API 侧靠全局的
     `X-Admin-Request: 1` 校验 + 每条写 `admin_api:*` 审计兜底 ——
     **不做「批量静默执行」这类便利**；
  5. **审计可分辨来源**：管理面写的动作前缀统一 `admin_api:`（`punish_release` / `punish_mute` /
     `punish_kick` / `punish_blacklist` / `blacklist_add` / `blacklist_remove` /
     `appeal_accept` / `appeal_reject`），理由里带短码与关键参数，`targetUserId` 记当事人 ——
     与群里点的同类动作能区分开；
  6. **先只读、后写**：每条域先有只读页（P1）再有写按钮（P2）。理由不是流程洁癖：
     只读页让「这条记录现在什么状态、谁做的」变成共识，写按钮才会被正确使用。
- 理由：管理面的价值是「不用开 QQ 就能办事」，不是「给同一件事造第二套规则」。
  同源 + 对齐门槛 + 二次确认 + 审计，这四条合起来才让「在浏览器里点一下」和「在群里发一条指令」
  等价；缺任何一条都会出现「两边行为不一样」的坑。
- 影响：`src/adminApi/{server,backend}.ts`（E1-j / E1-k 的写端点 + `punish` / `addBlacklist` /
  `removeBlacklist` / `decideAppeal` / `setNotifyLevel` / `resetNotifyLevels` / `sendNotifyTest` /
  `addRuleKeywords` / `removeRuleKeywords` / `resetRuleFields` / `resetRuleGroup` / `setAlias` /
  `removeAlias` / `createActivity` / `bindActivityGroup` / `unbindActivityGroup` / `updateActivity`
  + `GET /api/activities/fields`）、`src/adminApi/errors.ts`（复用 `conflict`）、
  `src/services/activitySettings.ts`（字段表 / 解析 / 执行，指令层与管理后台共用）、
  `src/services/commands/activityCommands.ts`（`applyActivitySetting` 变成薄封装）、
  `src/runtime.ts`（把 `moderationNotifier` 等领域服务与 `AdminCommandService.updateActivitySetting`
  注入管理后端，让通知结论走同一条私信通道）；
  前端 `PunishmentsView` / `BlacklistView` / `AppealsView` / `NotifyView` / `RulesView` /
  `AliasesView` / `ActivitiesView` 加操作列与二次确认弹窗。
  测试：`test/adminApiP2Writes.test.ts`（29 条：解除连带通过申诉 / 改时长 / 移出群 / 拉黑的本群与全局
  权限 / 权限不足写拒绝审计 / 黑名单增删与「不在名单里」的语义 / 申诉通过与驳回 / 重复处理 409 /
  不存在 404 / 关键词逐条增删 / 恢复继承 / 别名 / 通知门槛与测试推送 / 活动创建与发布群绑定 /
  改活动字段的旧值 → 新值 / 满员广播标记 / 递补不私信 / 非法值不落库）、
  `test/activitySettings.test.ts`（14 条：字段表与别名唯一性 / 各字段补丁与 clear / 连带副作用
  顺序 / capacity clear 生效 / 递补释放冻结名额）、
  `test/adminApiServer.test.ts`（HTTP 层：缺 CSRF 403、非法 action 400、缺 `seconds` 400、
  本群黑名单缺 `group` 400、活动字段目录与 PUT 的参数校验、只读巡检 503）。
  **能力边界**：只剩 P3 的权限授予 / 撤销（`/perm`）尚未搬上来（仍在机器人里做）；
  后台的批量操作一律不支持。

## ADR-0059：统计报表只用**已有记录**做聚合，不新增埋点

- 状态：已实现（已发版，见 CHANGELOG；E5 的**非 AI** 部分）
- 背景：E5「统计报表」要做群活跃 / 审核量 / 活动报名 / 通知投递四块。最直接的做法是加一张
  「事件埋点表」（每次消息 / 动作都写一行）再按天 rollup —— 但那是**为了报表给机器人加一条
  只增不减的写入路径**：多一份存储、多一份保留策略、多一个失败点，而且历史不可回填。
- 决策：
  1. **只用已有记录聚合**：报表读的是已经在库、且各自有业务用途的数据 —— 审计（`audit`）、
     入群审批动作（审批结果落审计）、处罚（`punishments`）、活动报名（`activity_registrations`）、
     通知投递（`notification_deliveries`）。不为报表新增写入路径，也不回填历史；
  2. **群活跃 = 每天「群内事件」合计** = 入群审批动作（通过 / 拒绝 / 超时）+ 处罚 + 活动报名 +
     通知投递。它是**管理事件量**，不是发言量 —— 页面与本文都写清，避免误读；
     将来若要「发言量」，那是另一个决定（要新增写入路径），不在本条内；
  3. **审核量只统计审批结果**（审计里的 `approve_join_request` / `reject_join_request` /
     `expire_join_request`）；**待处理不进报表**（要看实时队列去 `GET /api/pending`，
     免得同一个数字在两处口径不同）；
  4. **活动报名**把「本期新增」（`ActivityRegistration.createdAt` 落在窗口内）与「当前报名数」
     分开给；候补与名额只给当前快照，不假装是历史；
  5. **分桶按本地日**（`YYYY-MM-DD`），窗口含起点与今天；**没有事件的天补 0 行**，
     图表与 CSV 都不会断档；天数夹在 1–90（默认 7）；
  6. **门槛与导出**：平台超管 240 可不带 `group` 看全量；其余人必须带 `?group=`（缺参数 400）
     且本群 ≥130。CSV 与页面同一份装配、走「脱敏 / 完整」两档：默认长表只出展示标签
     （群号 / 短码），`full=1` 追加内部群 ID 列且要 240；两种都写 `admin_api:report_export` 审计；
  7. **不做报表订阅 / 定时推送**：先只做「打开页面看 + 手动导出」；真有周期性需求时另开一条
     （要定推送对象、频率与失败处理）。
- 理由：报表是**读侧能力**，不该为了可用性把风险搬到写侧。已有记录里的时间戳与群归属足以支撑
  这四块；缺的指标（发言量 / 消息量）宁可不给，也不用「悄悄多写一张表」来换。
- 影响：`src/adminApi/reports.ts`（纯聚合 + CSV：`buildAdminApiReports` / `buildReportsCsv` /
  `normalizeReportDays`）、`src/adminApi/server.ts`（`GET /api/reports`、
  `GET /api/reports/export.csv` 与逐路由门槛）、`src/adminApi/backend.ts`（`collectReports`
  让读端点与导出共用同一份装配）、`src/services/export.ts`（`renderCsv` 导出复用）；
  前端 `web/src/views/ReportsView.vue` + `api/admin.ts` 的 `reports` / `reportsExportUrl`
  与导航「报表」。
  测试：`test/reports.test.ts`（9 条：天数夹取 / 0 行补全 / 群活跃口径 / 群过滤与全量排序 /
  活动明细与满员 / 投递失败 / CSV 两档与转义）、`test/adminApiServer.test.ts`（HTTP：全量 240、
  缺 group 400、本群 120 → 403、只读巡检 503、CSV 带 BOM 与参数透传）、
  `web/src/views/ReportsView.spec.ts`（4 条组件测试）。
  **能力边界**：不做发言量 / 消息量（需要新增写入路径）、不做订阅与定时推送、不做自定义维度
  （先把四块的固定口径做对）。

## ADR-0060：权限授予 / 撤销只在超管面做，并且不许「自我降权」

- 状态：已实现（已发版，见 CHANGELOG；P3）
- 背景：`/perm` 改的是**判定权限的那张表**（`permission_grants` + 内存里的三张集合）：误点一次
  可能把自己或别人的「群管理员 / 审核员」拿走，最坏是**把最后一个超管撤掉** —— 从此谁都改不了
  权限，只能上服务器改库。机器人里的 `/perm` 已有两条护栏：只有平台超管能执行；
  `PermissionService.revokeSuperAdmin` 拒绝撤掉最后一个超管。
- 决策：
  1. **门槛只有一档**：平台超管 240 —— 管理面不另开「群超管能改本群审核员」这种口子，
     免得「谁能在后台改权限」与「谁能在群里改权限」变成两套口径；
  2. **与指令层同源**：直接调 `PermissionService` 的 grant / revoke（经 `permissionRoles.ts` 的
     类型化入口），领域层护栏（最后一个超管不能撤）照旧生效；
  3. **不许自我降权**：管理面拒绝「撤销自己的 `super`」—— 浏览器里点一下就把自己锁死，
     页面上没有回滚入口；要让**别的超管**来撤。群内角色不额外禁止（本群超管撤掉自己的群管理员
     仍可接受，且随时能被超管加回来）；
  4. **改完必须看得见**：二次确认里写「谁 / 会获得或失去 / 哪个角色 / 在哪个范围」，回执给
     `changed` 与改完后的成员名单；撤销一个本来就没有的授权**如实回 `changed: false`**
     （不假装成功），审计记 `rejected`；
  5. **每条都写审计**：`admin_api:perm_grant` / `admin_api:perm_revoke`，理由里带角色、范围
     与目标，`targetUserId` 记当事人 —— 与群里 `/perm` 的入口能区分开；
  6. **只做「一条一条改」**：不做批量导入 / 导出权限矩阵（那是另一套能力，风险与审计面都不同）。
- 理由：「最小权限」的反面是**把自己锁在外面**。同源 + 最高门槛 + 二次确认 + diff +
  禁止自我降权，这五条合起来才让「在后台点一下」不比「在群里发 `/perm`」更危险。
- 影响：`src/services/permissionRoles.ts`（类型化角色入口，指令层与管理面共用）、
  `src/services/permissions.ts`（新增只读的 `listGrantedGroups()`）、
  `src/services/commands/permCommands.ts`（别名解析后落到共享入口）、
  `src/adminApi/{server,backend}.ts`（`GET /api/permissions`、`POST /api/permissions`）；
  前端 `web/src/views/PermissionsView.vue` + `api/admin.ts` + 导航「权限」。
  测试：`test/adminApiP3Perms.test.ts`（10 条：总览形状 / 授予与撤销 / 重复操作 `changed: false`
  与 rejected 审计 / 自我降权被拒 / 最后一个超管护栏 / 门槛 240 / QQ号与群号解析）、
  `test/adminApiServer.test.ts`（HTTP：240 门槛、参数校验、只读巡检 503）、
  `web/src/views/PermissionsView.spec.ts`（4 条组件测试：二次确认、`changed: false` 如实显示、
  非超管不发请求、没有群时群角色被拦）。
  **能力边界**：不做批量 / 权限矩阵导入导出；不做「权限变更通知」。

## ADR-0061：受理过重启的目标版本不再排第二轮（自动 / 手动重启共用一份「已受理」记忆）

- 状态：已实现（已发版，见 CHANGELOG）
- 背景：v0.25.0 上线后真机报两条 —— ①**一次部署通知两次、机器人改版两次**（间隔 5s）；
  ②**手动重启后又自己重启一次**（两条「新版本已上线」回执相隔约 3 分钟）。根因是同一条：
  「重启被受理」（`runtime.restart.request` 返回 `true`）**不等于旧进程已经退出** ——
  旧进程还要 `await runtime.flush()`、跑退出前自检、拉起 `scripts/respawn.mjs`、等新进程起来，
  真机这段窗口有好几秒；期间统一扫描周期（`TickScheduler`，默认 60 秒）照跑。
  `DeployWatcher` 受理时清掉了 `pendingState` 却**没记住目标版本**，于是同一个版本被当成
  「没处理过」→ 再通知一次、再排一轮重启。手动 `/restart` 更是另一条入口，压根不告诉部署监测
  「这次重启已经安排上了」—— 两条路撞车时会各自拉起一个助手、各写一条重启回执。
- 决策：
  1. `DeployWatcher` 新增**已受理记忆**（`scheduledVersion`）：`markScheduled(targetVersion)`
     记下「这个目标版本已经排好重启」，`runOnce()` 对同一目标版本直接返回 —— 不提醒、不再排；
  2. **受理即回写**：部署自动重启在 `fireRestart()` 受理后回写；手动 `/restart` 在
     `runRestartFlow` 排好 respawn 助手后回写（同一入口，覆盖指令层 / 重启卡按钮 / 管理后台）；
  3. 记忆随 `resetStreak()` 一起清掉（磁盘版本回落、撤回部署、读到 `unknown`）——
     撤回部署后再重新上传同一版本仍会重新给机会；版本一变（`target !== scheduledVersion`）
     也照旧重新走全流程；
  4. `main.ts` 的重启流程加**单飞闸**：同一时刻只允许一条 `runRestartFlow`，后续请求直接
     放行（记 warn `restart request ignored`），免得拉起两个 `scripts/respawn.mjs`、
     写出两条重启回执、把进程拉起两次；闸门只在**没走成**时复位（自检没过 / 助手没起来 /
     助手启动后立刻报错），**排好了就一直关着** —— 旧进程两三秒后就退出，这段时间再来一条
     正是「第二次重启」最容易被触发的窗口；
  5. 未捕获 rejection 收口：`restartHandler` 从裸 `void runRestartFlow(info)` 改成带 `catch`，
     出错时记 error、`blockVersion` 拦掉同一版本的自动重试、并通知「等这次重启的人」；
     部署自动重启的 `requestedBy` 是 `deploy-watcher` 占位符（不是真实用户），改发全部全局超管。
- 理由：「受理」是**同步**承诺（命令层立刻回执），「退出」是**异步**结果 —— 两者的时间差
  必须落在状态里，否则扫描周期会把同一次部署看两遍。把同一份记忆同时挂在自动与手动两条
  入口上，才不用去猜第二次重启来自哪条路；闸门选「排好就关」而不是 `finally` 复位，
  是因为复位的语义是「可以再排一次」。
- 影响：`src/services/deployWatcher.ts`（`scheduledVersion` + `markScheduled` + `runOnce()`
  早退 + `resetStreak()` 清记忆）、`src/main.ts`（单飞闸、回写 `markScheduled`、
  助手起不来 / 启动后报错的通知与拦版本、`announceRestartAbort`）。
  测试：`test/deployWatcher.test.ts`（受理后同版本不再通知 / 不再排第二轮、手动回写后不再排、
  版本再变重新提醒、撤回再上传重新给机会；原「没有收件人」用例改走「未被受理」路径）、
  `test/runtimeWiring.test.ts`（接线守卫：`markScheduled` 与单飞闸仍在）。
  **能力边界**：`scheduledVersion` 是**进程内**记忆，进程活着才有效（重启本身就是它要拦的那个
  动作，所以不需要跨进程持久化）；现象 ② 的「两条回执相隔 3 分钟」若来自 `respawn.mjs` /
  自检路径本身拉起了两次，仍需真机 `logs/` 与 `data/restart-notice` 才能定论 ——
  本次修复覆盖的是「重复排重启」这条已定位的路径。

## ADR-0062：机器人定时发言——默认关闭、每群群管 130 自治、cron 5 段、「错过不补发」

- 状态：已实现（**0.27.0 起**，见 CHANGELOG 的 `[0.27.0]`）
- 背景：用户 2026-10-03 提出「加一个 P0 TODO：机器人定时发言。默认关闭，支持自定义 / 引用 /
  卡片 / 按钮等。」；三条口径当场拍定 —— ① 消息形态**四种都要**（模板里各做成可选项）；
  ② 门槛与范围 = **本群群管理员 130 各自配本群**；③ 时间表 = **标准 cron 5 段**。
  另外定了一条：**不做静默时段**，但配置与查询都要回**后五次执行时间**。
- 决策：
  1. **默认关闭是双层的**：平台总开关 `SCHEDULED_ANNOUNCE_ENABLED`（热改项，默认关）+
     每条任务 `enabled: false`（**新建出来就是停用**，要显式启用）。两层都开才可能发出。
     总开关关着时任务照旧保留（列表里如实标出来），只是不触发。
  2. **门槛与范围**：本群群管理员 130，只作用于本群 —— 没有「全局任务」，也不能配别的群；
     与指令层**同源**（ADR-0058）：群里 `/announce` 与后台页调**同一个领域服务**，
     校验、落库、发送、审计都同一份。
  3. **时间表 = 标准 cron 5 段**（`分 时 日 月 周`，本地时区）：`*`、`a`、`a-b`、`a/n`、
     `a-b/n`、逗号列表都支持；星期 `0` 或 `7` = 周日；`日` 与 `周` **同时限定**时按标准语义
     「满足任一」（`0 0 1 * 1` = 每月 1 日**或**每周一）。解析器自己写（不引依赖），
     明确**不接受**带秒的 6 段与 `@daily` 这类宏，报错给能直接看的中文原话。
  4. **触发与幂等**：由 `TickScheduler` 新增的 `scheduled-announce` 任务驱动（**不新起定时器**；
     精度 = 扫描周期，最小 1 分钟，对分钟粒度的 cron 足够）。去重键是「**任务 + 触发的那一分钟**」：
     **重启不重发**（`lastFiredAt` 落库）、**错过的时间点不补发**（进程停过就是没发，
     不往回倒着补）。发送失败**不重试** —— 下一轮不是同一个触发时刻。
  5. **每小时上限**（`SCHEDULED_ANNOUNCE_HOURLY_LIMIT`，默认 6，`0` = 不限）：按**群**计数并落库，
     防手滑把 cron 写成 `* * * * *`；超限只记日志 + 私信配置者，不静默丢弃。
  6. **消息形态**：`text` 走**纯文本通道**（官方的 `<@!openid>` 提及只在这条通道生效）；
     `card` 才支持**引用块**与**按钮**（官方按钮只挂在 Markdown 消息上）。降级链沿用
     `RichMessageSender`：markdown+按钮 → markdown → 纯文本；按钮数量与行宽受卡片标准硬约束
     （每行 ≤5 个、一行文字总长 ≤12 字、文字 ≤10 字）。
  7. **「引用」有三种读法，都做成可选项**：**(a)** 正文里的 Markdown 引用块（`quoteCardLines`）；
     **(b)** 按钮点击后带引用回复（官方 `action.reply`，`CardButton` 新增 `reply`，
     默认仍是 `false`）；**(c)** 发送时**引用回复上一条机器人消息** —— 需要目标消息的 `msg_id`，
     官方只在 5 分钟被动窗口内有效，所以实现是「窗口内有过机器人消息就带引用，否则普通发送」，
     并且**绝不因为带不上引用而让整条发不出去**（为此 `RichSendResult` 补了 `messageId`）。
  8. **失败与审计**：发送失败**只私信配置者**（群里不留失败痕迹，免得像机器人抽风）；
     审计的 **actor 归「当初配置这条任务的人」**（不是 system）—— 内容是以机器人身份发出的，
     追责要追到人；发送成功记 `executed`、失败记 `rejected`，增删改启停各写一条（改带摘要）。
  9. **展示口径**：列表、单条查询与**每次配置的回执**都给「**后五次执行时间**」
     （`nextFireTimes` 逐日推进：`0 0 29 2 *` 这种跨年闰年也能算出来，`0 0 30 2 *` 这种
     永不触发的组合**快速返回空**而不是挂住），让人当场确认 cron 写对了没有。
  10. **存储**：群配置 KV（`group_settings` 里每群一个 JSON 数组 + 一行触发记录），
      **老库免迁移**（与 `notifyTopicLevels` 同一张表）；管理 API 的只读巡检进程直接读同一张表、
      共用同一份换算（`announcementsViewOf`），所以两边看到的形状不会漂。
- 理由：门槛取 130 与入群审批 / 规则同一档（群管对自己群负责，不需要惊动平台超管）；
  默认关 + 双层开关，是因为「新功能自己开始往群里发消息」是最容易出事的那类变更；
  选 cron 而不是自然语言，是为了**可校验、可测、不引依赖**；「不补发」是因为定时发言的价值
  就在「按时」—— 事后补一堆过期公告比不发更糟；actor 归配置者，是因为机器人身份发的内容
  必须能追到具体的人。
- 影响：`src/services/scheduledAnnouncements.ts`（cron 解析 / 渲染 / 群配置 KV 存储 / 服务）、
  `src/main.ts`（`TickScheduler` 任务）、`src/services/health.ts`（新模块 `announce`）、
  `src/config.ts` + `src/services/platformSettings.ts`（两个热改项）、
  `src/services/commands/announceCommands.ts` + `src/services/adminCommands.ts`（`/announce`）、
  `src/services/richMessages.ts`（`RichSendResult.messageId`）、`src/services/cardTemplate.ts`
  （按钮 `reply`）、`src/adminApi/{scopes,server,backend,main,settings}.ts`（新域 `announce` +
  5 条路由）、`web/src/views/AnnouncementsView.vue`（后台页）。
  测试：`test/scheduledAnnouncements.test.ts`（26 条：cron 正反例 / 跨年闰年 / DOM+DOW 语义 /
  三种触发情形 / 重启与错过 / 每小时上限 / 失败只私信 / 引用窗口 / 按钮降级）、
  `test/announceCommands.test.ts`（12 条）、`test/adminApiAnnouncements.test.ts`（14 条）、
  `web/src/views/AnnouncementsView.spec.ts`（8 条）。
  **能力边界**：不做静默时段（群管写几点就是几点，机器人不替他改主意）；不做私信 / 站外定时；
  不做跳转链接按钮（现在的按钮只有指令按钮与回调按钮）；「引用回复」那条要真机取证 ——
  主动群消息带一个过期的 `msg_id` 会不会整条失败（失败要能自动剥掉引用重发），已记进 TODO §4。

## ADR-0063：发送按 **at-most-once** 处理——结果未知就不重试（宁可少一条，不要重复两条）

- 状态：已实现（**0.27.1 起**，见 CHANGELOG 的 `[0.27.1]`）
- 背景：0.26.0 → 0.27.0 一次部署，超管仍然收到**两条**「发现新版本」（间隔 20s）。
  排查后确认直接来源在**发送侧**（不是部署监测重复通知）：
  - `FetchTransport` 用 `AbortSignal.timeout(10_000)`；**超时只说明「我们没等到响应」**，
    平台很可能已经把这封私信投出去了；
  - `SendThrottle` 默认对**所有**错误退避重试（`maxAttempts` 3、延迟 1s→2s），
    `RichMessageSender` 失败后还会**逐级降级**（markdown+按钮 → markdown → 纯文本）再发一遍；
  - 两条链路叠加就是「一条消息发成两条」：10s 超时 + 1s 退避 + 10s 超时 ≈ **20s**，
    与真机观察的间隔对得上。
- 决策：**消息发送按 at-most-once 处理**：
  1. 新增 `isUnknownOutcomeError(error)`：拿不到 HTTP 响应（`TimeoutError` / `AbortError` /
     `ECONNRESET` / `EPIPE` / socket hang up）→ **结果未知**；
     「连都没连上」（`ENOTFOUND` / `ECONNREFUSED` / `EAI_AGAIN`）与「拿到响应的失败」
     （`QQOfficialAPIError`：限流 / 4xx / 5xx）→ **已知失败**；
  2. `SendThrottle` 加 `shouldRetry`：**结果未知不重试**；限流仍等冷却后重试
     （它明确意味着「没发出去」），其余已知失败照旧退避重试；
  3. `RichMessageSender`：结果未知**立刻停手**，不再换形态 / 换通道重发，如实回
     「结果未知：没等到响应，未重试以免重复发送」—— 由调用方决定要不要告诉人；
  4. 顺带修掉一个旧坑：以前超时会被 `classifyKeyboardFailure` 判成「平台不支持按钮」，
     把该目标的键盘**永久关掉**（把「这次没等到」当成「以后都不行」）；现在只有已知失败才做这个判定。
- 理由：官方没有消息幂等键，**「至少一次」在这里等于「会给用户发重复消息」**；
  重复提醒比少一条提醒更糟（用户已经为这件事报过两次）。
- 影响：`src/adapters/qqOfficialError.ts`（判据）、`src/adapters/sendThrottle.ts`（`shouldRetry`）、
  `src/services/richMessages.ts`（未知结果直接返回）、`src/services/deployWatcher.ts`（日志补 `pid`）。
  测试：`test/sendThrottle.test.ts`（超时只尝试一次 / `ECONNRESET` 不重试 / `ECONNREFUSED` 仍重试）、
  `test/richMessages.test.ts`（超时只发一次、不降级、不关键盘；已知失败仍照旧降级）。
- **代价与边界**：超时后这条消息**可能真的丢了**（部署提醒会少一条，但重启回执照旧会到）——
  这是刻意的取舍：官方没有幂等键，精确一次做不到，只能选「宁少勿重」。
  另外，**进程内记忆拦不住「两个进程各提醒一次」**：如果真机日志里
  `new deploy detected` 出现**两次且 pid 不同**，那是「守护进程（pm2 / systemd / docker
  restart:always）与自我重启助手各拉起一份」—— 要改的是守护方式（只留一个拉起者），
  跟这条 ADR 无关；日志已补 `pid` 便于一眼分辨。

## ADR-0064：同一个应用目录只允许一份机器人进程（启动时抢单实例锁）

- 状态：已实现（**0.27.1 起**，见 CHANGELOG 的 `[0.27.1]`）
- 背景：用户报「0.26.0 → 0.27.0 又收到两条『发现新版本』」，间隔 20s。真机取证（2026-10-04）：
  - `ps -ef | grep dist/main.js` 里**两个** node 进程（pid 622365 / 622427，**父进程都是 1**，
    起于 11:57 / 11:58 —— 自我重启助手拉起的游离进程）；
  - 日志里每次部署都是**两条** `new deploy detected`，间隔随机：0.4s（0.23.1）、2s（0.23.2）、
    8s（0.24.0）、8.2s（0.24.1）、5s（0.25.0）、7.4s（0.26.0）、20.3s（0.27.0）——
    正是「两个进程各自每 60s 扫一轮、各自在磁盘落地后的下一跳提醒」的相位差。
  两个进程同时从同一个应用目录跑，各自：① 各发一张「发现新版本」；② 各重启一次
  （于是两边的 `respawn.mjs` 又各拉起一份，**自我维持成两份**）；③ 各自连网关、
  各跑一套周期任务（**定时发言会重复发言**）；④ 同时写同一个 SQLite。
- 决策：**启动时抢单实例锁**（`data/bot-instance.lock`，内容 `{pid, startedAt, version}`）：
  1. 锁里 pid **还活着且不是自己** → 记 `error`、写 `data/duplicate-instance.json`、
     **以退出码 1 拒绝启动**（旧进程继续服务，绝不出现两份同时在跑）；
  2. 锁里 pid 已经不在（崩溃 / 被 kill / 上次重启没写回）→ **直接接管**；
  3. 抢锁发生在**接数据库 / 连网关之前**（否则第二份已经抢了监听口、连着同一个 SQLite）；
  4. 优雅退出（含自我重启）时 `releaseInstanceLock()`；自我重启的交接是安全的 ——
     `scripts/respawn.mjs` 会等旧进程消失后才拉起新进程，那时锁里的 pid 已经死了；
  5. 锁文件写不动（权限 / 磁盘）只记 warn，**不拦住启动**：宁可少了这层保护，
     也不能因为一个文件让机器人起不来。
- 理由：这是**架构级**约束（一份进程对应一份内存态、一套周期任务、一个网关会话），
  不是「多发一条通知」的问题 —— 两份进程会重复发言、重复跑任务、双写同一个库。
  进程内的「已受理 / 已通知」记忆永远拦不住它（ADR-0061 的边界就在这里），
  所以要在**进程之外**（共享的 `data/` 目录）立一条规矩。
- 影响：`src/services/instanceLock.ts`（抢 / 放 / 探活 / 拒绝证据）、`src/main.ts`
  （接库前抢锁、退出时放开、拒绝启动走非零退出码）、`test/instanceLock.test.ts`（8 条）、
  `test/runtimeWiring.test.ts`（接线守卫：抢锁在 `connectPersistence` 之前、退出时放开、
  拒绝启动留证据并非零退出）。
- **运维注意**：只能有一个「拉起者」。用 pm2 / systemd / docker `restart:always` 时
  **不要再依赖自我重启**（`/restart` 仍可用，但守护进程也会拉起一份 → 从 0.27.1 起
  第二份会被单实例闸拒绝并把原因写进日志与 `data/duplicate-instance.json`）。
  真机上先 `ps -ef | grep dist/main.js` 确认只有一份，再启动。

## ADR-0065：部署形态改成「单文件产物包 + 机器人自解」，提醒与自动重启解耦

- 状态：已实现（已发版 **0.29.0**，2026-10-04）—— 见 CHANGELOG 的 `[0.29.0]`；真机验收项在 TODO §4.7
  **后续修正（口径 B：先提醒再应用）已实现并随 `0.30.0` 发版**（2026-10-12）—— 见本节末尾的「后续修正」。
- 背景（两次真机事故）：
  1. **慢**：CD 是 FTP **逐文件**同步，一次部署传 `dist/**` 要 **8m33s**（实测 ≈1s/文件）；
     慢的原因是**文件数**，不是体积；
  2. **不可靠**：自检失败触发回滚时，`restoreDistFromBackup()` 是**覆盖式还原**（往现有
     `dist/` 上拷快照，不清空），同时绕过了 FTP 的 `ftp-sync-state-*.json` —— 于是
     ① 产出**混装 dist**（真机：`package.json` 是 0.27.3，`main.js` 是新的，
     `adminApi/backend.js` 与 `services/platformSettings.js` 却是旧的）；
     ② 之后的上传被同步状态**跳过**，版本号升了、代码没升，功能迟迟不生效；
  3. **误导**：部署监测「版本号变了但 `dist` 指纹没变」是**静默跳过**，等于对这种情况哑巴；
     而且 `AUTO_RESTART_ON_DEPLOY=off` 时**连提醒都没有**（用户明确要求：没配自动重启也要提醒）。
- 决策：
  1. **两段上传、只传 2 个文件**（保留 ADR-0057 的「标记最后落地」）：
     先传 `incoming/deploy-<版本>.tgz`（`dist/ web/dist/ scripts/ pnpm-lock.yaml .env.example`），
     **最后**传 `incoming/deploy-<版本>.json`（版本 / commit / **sha256** / **dist 指纹** / 构建时间）；
     包里另带 `dist/build-info.json`（版本 + commit + 指纹，构建期生成）。**不再需要同步状态文件**；
  2. **机器人自解**（`DeployInstaller`，由统一扫描周期驱动）：扫 `incoming/` → **sha256 校验**
     （防半传）→ 解到 `data/incoming/<版本>/` → 用 `distFingerprint()` 与包内 `build-info.json`
     **自证** → **整目录原子替换**（`dist` / `web/dist` / `scripts`；`data/`、`.env`、`logs/` 绝不碰）
     → 走既有「自检 → respawn」；成功写回执 + 记 `data/deploy-state.json`，
     失败则还原上一个包 + 坏包改名 `*.failed-<ts>` 留着 + 私信超管；
  3. **包同时当备份**：应用成功的包归档到 `data/packages/`（保留最近 **3** 个），
     `deploy-state.json` 记 `{appliedVersion, appliedSha, previousVersion, previousSha}`；
     「**回滚到上一版本**」= 重新应用上一个包（同一安装器、同一套校验），
     入口在 `/status proc` 卡片与后台「状态」页（平台超管 240、二次确认、写审计、回执写明 `vX → vY`）；
  4. **提醒与自动重启解耦**：`DeployWatcher` 的生效判据只看 `DEPLOY_CHECK_INTERVAL_MS`
     （`0` = 关闭监测）；`AUTO_RESTART_ON_DEPLOY` 只决定「到点要不要自己重启」：
     关着时**照样提醒**（卡片文案改成「自动重启已关闭，请手动重启加载新版本」），到点不动手，
     同一目标版本仍然只提醒一次；
  5. **回滚不再制造混装**：`restoreDistFromBackup()` 改成**整目录替换**（先清空再拷快照），
     并在回滚时 **`rm -f ftp-sync-state-*.json`**（它自己知道「我绕过了同步器改文件」，主动作废状态，
     下一轮 CD 因此全量；这是「回滚后一次性全量」而不是「每次都全量」）；
  6. **不允许再静默**：「版本号变了但 `dist` 指纹没变」从日志改成**私信超管**
     （「可能是上传被跳过（回滚过？），请检查 `dist/`」）；启动时把
     `{version, distFingerprint, buildInfoCommit}` 记进日志、`/healthz` 与 `/status proc`。
- 理由：把「传输方式」从**一堆小文件**换成**一个包**，同时解决慢与不可靠两件事；
  校验与指纹自证让「版本号骗人」在**上线前**就暴露；包天然是备份与回滚的载体（不再依赖快照）；
  提醒与自动重启解耦是用户明确要求（没配自动重启时至少要知道有新版本）。
- 影响：`.github/workflows/cd-ftp.yml`（改打包 + 两段上传）、新 `src/services/deployInstaller.ts`、
  `src/services/deployWatcher.ts`（判据与文案）、`src/main.ts`（装配 + 回滚钩子）、
  `src/core/buildInfo.ts`（`build-info.json` 读取与自证）、`src/services/distSnapshot.ts` /
  回滚路径（整目录替换 + 作废状态）、`src/adminApi/*`（回滚端点与页面按钮）、
  `docs/ADMIN-API.md` / `docs/OPERATIONS.md`（手工应用 / 回滚 / 清状态 SOP）、`CHANGELOG`。
  **能力边界**：不碰 `data/` `.env` `logs/`；`incoming/` 与 `data/packages/` 自动只留最近 3 个；
  `workflow_dispatch` 保留 `mode=files` 应急开关（退回老的逐文件上传）。

- **后续修正（2026-10-04，口径 B：先提醒、再应用）**：0.29.0 的实现是「扫到标记就应用」——
  成功时唯一的信号是几秒后的重启回执，用户的实际感受是「部署完了、**没有重启提醒**、机器人自己
  重启了」。用户拍定按**逐文件模式的口径**对齐：`DeployInstaller` 拆成「校验（`prepare`）」与
  「应用（`commitPrepared`）」两段，校验通过（sha256 → 解包 → 指纹自证，**一个字节都不动现役
  产物**）之后先私信全部超管一张卡：「发现新版本 vX（已校验通过 · sha256 前 12 位）· 当前运行
  vY · 计划 N 分钟后自动应用并重启」+「取消自动应用 / 立即应用并重启」两个按钮；到点
  （`deployRestartDelayMinutes`，默认 10 分钟）才**整目录替换 + 重启**。
  - **「取消」= 放弃这份投递**（与逐文件模式的「产物已在磁盘上、只是不自动重启」不同，所以文案
    也分开）：产物一个字节都不动，`incoming/` 里两个文件改名 `*.cancelled-<ts>` 留证 ——
    为什么不做成「只记内存的黑名单」：那样下次重启进程时这份包又会冒出来自动应用（用户已经说了
    「不要这一版」）；改名之后它既不在投递队列里，也不会被 `trimIncoming()` 顺手删掉；
    想上线就重新发布一次（新的一次投递 = 重新提醒）。
  - `AUTO_RESTART_ON_DEPLOY=off`：**照样提醒、到点不动手**，包一直留在 `incoming/` 里等着
    （**不需要重新发布**）；用户打开开关后下一轮扫描按原计划应用 —— 与逐文件模式完全同一套语义。
  - **立即应用**（卡片上的「立即应用并重启」）不等宽限期；**回滚会丢掉待应用的投递** ——
    否则宽限期一到，刚回滚下去的版本又被顶上来。
  - 两条「新版本」来源（包模式 / 逐文件模式）合成**一个控制面**（`combineDeployControls`，
    包模式优先）：卡片按钮、`cb:deploy:cancel` / `cb:deploy:now` 回调、后台「状态」页
    （`GET /api/tasks` 的 `deploy`）都只认它；`DeployPending` 多一个 `mode`（`files` / `package`），
    卡片文案据此区分「立即重启」与「立即应用并重启」。
  - 代价（记下来）：一次包部署从「1 分钟内」变成「1 分钟 + 宽限期」；`incoming/` 里多个包排队时
    **逐个**提醒 + 逐个宽限期（首跳那种「0.29.0 与 0.29.1 两个包都在 `incoming/`」会有两次提醒、
    两次重启）。换来的是「不会在没有任何预告的情况下换掉正在跑的版本」。
  - 落点：`src/services/deployInstaller.ts`（`graceMs` / `autoApply` / `runningVersion` /
    `pending` · `cancel` · `restartNow`）、新 `src/services/deployControl.ts`、
    `src/services/commands/deployCommands.ts`（两套文案）、`src/main.ts`（装配 + 新版本卡按钮）、
    `src/services/deployWatcher.ts`（`DeployPending.mode`）；
    测试：`test/deployInstaller.test.ts`（宽限期 7 条）、`test/deployControl.test.ts`、
    `test/commands/deploy.test.ts`、`test/runtimeWiring.test.ts`。

## ADR-0066：`.env` 只留核心项 —— 能搬的全搬进系统配置，老值一次性导入

- 状态：已实现（已发版 **0.29.0**，2026-10-04）—— 见 CHANGELOG 的 `[0.29.0]`；真机验收项在 TODO §4.8
- 背景：
  1. `.env` 里混着两类东西：**核心项**（密钥 / 数据库 / 监听口 / 日志 / 路径 —— 改了必须重启，
     或连库之前就要用）与**本来就能热改的运行参数**（保留期 / 各种周期 / 部署监测 / 定时发言…）。
     后者早就有 `/config` 与管理后台「配置」页（`platform_settings` 表）可改，但**默认值仍然只能从
     `.env` 改** —— 于是「能热改」变成半句空话：想改默认行为还得登服务器改文件 + 重启，而且
     「`.env` 与库里的覆盖值谁赢」得靠人记。
  2. 用户 2026-10-04 拍定：**能搬的全搬**（`.env` 只留密钥 / 引导 / 进程与网络形态 / 日志 / 路径 /
     `ADMIN_API_ALLOWED_OPENIDS`），并点名把管理后台的 `ADMIN_API_SESSION_TTL_MINUTES` /
     `ADMIN_API_TOKEN_TTL_MINUTES` / `ADMIN_API_RATE_LIMIT_PER_MINUTE` 也搬进来。
  3. 硬约束：**升级瞬间行为不能漂移** —— 老部署的 `.env` 里往往写着这些键（很多是从
     `.env.example` 抄下来的默认值），直接删掉读取链会让生效值悄悄变回代码里的默认值。
- 决策：
  1. **两个来源、边界清楚**：`.env` 只读**核心项**；热改项的**默认值写在代码里**
     （`src/config.ts` 的 `DEFAULT_*`），**生效值一律以 `platform_settings` 表为准**。
     唯一例外是展示时区（`displayTimezone` / `TZ`）：日志时间在连库之前就要用，所以它仍是
     「`.env` 启动默认 + 库覆盖」（定义里标 `envBacked: true`）。
  2. **启动时一次性导入**（新 `src/services/settingsImport.ts`）：对每个非 `envBacked` 的热改项，
     若进程环境里**存在**该键（`.env` 载入的结果也算）：
     ① 有「已导入」留痕 → 跳过（见第 3 条）；
     ② 库里已有覆盖行 → **忽略 `.env`**（以库为准）；
     ③ 值与内置默认相同 → **不写库**（生效行为本来就一致，不制造无意义的覆盖行）；
     ④ 值不合法 → **不拦启动**（老实现里整数项是直接抛错拦启动、布尔项是静默当成 `false`，
       都比这更糟）：只记 warn 日志 + 一条 `platform_config_import_problem`（`Rejected`）审计 +
       **一次**私信提醒；
     ⑤ 其余情形写库一次 + 留痕 —— 之后 `sourceOf` 是 `override`，`.env` 里这一项再改也没有作用。
     空串：整数 / 布尔项视为「没填」→ 回落内置默认（与老行为一致：老 `asInt` / `asBool` 对空串
     都是「返回 fallback」，fallback 就是同一个内置默认值）；文本项（`activityStatsFontUrl`）
     的空串是**合法值**（= 只用系统字体）。
  3. **「迁移做过没有」单独留痕，不看覆盖行**：判断依据是 `platform_settings` 里一行只写一次的
     留痕（键名 `__env_import__:<配置项key>`，值是 `{envKey, raw, importedAt}`），
     `PlatformSettingsStore` 读它、跳过它（不进面板、不算坏值），`clear()` **不动**它。
     为什么不能用「库里有没有覆盖行」：那样 `/config clear`（后台「恢复默认」）删掉覆盖行之后，
     下一次启动会把 `.env` 里的旧值**又导回来** —— 「回内置默认」只在本次进程内成立，与面板文案、
     `.env.example` 的说法直接矛盾（审查时用真库 + tsx 实测复现过）。
     留痕**只在真的写库之后**才写：坏值 / 与默认值相同的项不留痕 —— 用户把 `.env` 那一行改好之后
     还要能重新导入（留了痕就永远不生效了）。
     回执：真的导入了就写 `platform_config_import` 审计并**私信全部超管**（列出导入 / 忽略 /
     之前已导入 / 与默认值相同 / 没导入的键，并说明「`.env` 里这些行现在可以删掉了」）；
     同一个「值不合法」的问题集合**只提醒一次**（靠审计里的同签名记录去重 —— 不新造状态文件，
     否则每重启一次就多一张卡；代价是审计被保留期清掉后会再提醒一次，可接受）。
  4. **导入不参与自检**：导入排在 `isStartupCheck()` 早退**之后**，`node dist/main.js --check`
     不会导入、不写留痕（真机踩过：自检里的副作用会让「自检 JSON 说 ok、退出码却是 1」这类事故更难查）。
     ⚠️ 措辞边界：**「自检完全只读」不成立** —— 早退前它会跑 `runtime.load()`，其中
     「给现有超管补默认通知订阅」（`seedSuperAdminDefaults`）是带写库的。那是**既有行为**，
     已单列成 TODO（§2 的 P2），本条只保证「导入器不写库」。
  5. **读点改成「用的时候取当前值」**：管理后台三项（会话 TTL / 令牌 TTL / 限流）的所有读点都换成
     取值函数 —— `SessionStore` / `WindowRateLimiter` 接受 `number | (() => number)`，
     `AdminApiConfig` 只留**内置默认**（现取值由 `hotConfig` 注入），`AdminApiLinkService.issueFor`
     的默认 TTL、`/auth/token` 回执与 cookie 的 `Max-Age` 全部现取。CLI（`pnpm admin:token`）
     也读同一份库 —— `.env` 删掉旧键后，紧急签发仍拿得到生效值。
  6. **展示口径跟着改**：可改项接口多回一个 `envBacked`，界面据此区分「内置默认」与「`.env` 默认」；
     `.env` 只读段**只列真正留在 `.env` 里的核心项**（热改项一律只在可改项那段出现 —— `TZ`
     以前因为「`.env` 名 ≠ 配置项键」被两段同时列出，现在按 `envKey` 也一并过滤）。
  7. **模板与文档**：`.env.example` 砍到只剩核心项（每组一行「为什么必须在这里」），末尾用注释
     列出全部热改项名字并指向 `/config`；CONFIGURATION.md 的「数据保留」改成「系统配置（热改项）」；
     OPERATIONS.md 补「配置搬家」SOP（备份 `data/.env` → 升级 → 看私信回执 → 删行 →
     `/config clear <项>` 回默认）。
- 理由：让「必须重启才能改」的只剩真正必须重启的项；热改项只剩一个真源（库），
  「`.env` 与库谁赢」这类问题从此不存在；一次性导入保证升级不漂移，并且自带回执与审计，
  不需要人工执行迁移脚本。
- 影响：`src/config.ts`（默认值搬进来、不再读这些 env）、`src/services/platformSettings.ts`
  （`envBacked` / `IMPORTED_FROM_ENV_KEYS` / 3 个新项 / `persistent` / 导入留痕
  `wasImportedFromEnv` + `markImportedFromEnv`）、新 `src/services/settingsImport.ts`、
  `src/main.ts`（导入 + 审计 + 私信）、`src/adminApi/{config,session,rateLimit,server,host,loginLink,cliToken,main,settings}.ts`、
  `src/runtime.ts`、`src/services/commands/{configCommands,statusCommands}.ts`（文案 + `/status proc` 显示生效值）、
  `web/src/api/admin.ts` 与 `web/src/views/SettingsView.vue`、`test/settingsImport.test.ts` +
  配置页漂移守卫扩展、`.env.example` / `README.md` / `docs/{CONFIGURATION,ADMIN-API,ARCHITECTURE,SECURITY,OPERATIONS}.md`、CHANGELOG。
- 版本：**0.29.0**（删配置项 + 新增热改项 = 用户可见变更）。
- 能力边界：**不碰密钥类**（永不进库、永不回传）；**不做**运行期改监听口 / 换数据库；
  **不删** `platform_settings` 里已有的覆盖行（要删就 `/config clear`，或后台「恢复默认」）；
  未知 / 预留键原样留在 `.env` 里、导入器不报错也不管。

## ADR-0067：CI/CD 触发次数收敛 —— 不重复测，而不是少测

- 状态：已实现（已发版 **0.29.0**，2026-10-04）—— 见 CHANGELOG 的 `[0.29.0]`
- 背景（实测近 200 次 run）：
  - 谁在跑：CI **171** 次 / CD 24 次 / Dependabot 5 次；触发来源 push **167** / release 18 /
    dispatch 6 / PR 4；09-26～10-04 九天共 200 次，峰值 **47 次/天**（10-02），累计约 **194 分钟**；
  - 为什么这么多：① 每次 push 都跑全量 CI，**包括纯文档提交**；② 本仓库要求「代码与文档分开提交」，
    按「每提交一 push」做 → 一次改动 2 次 run；③ 发布时 CD 又把同一套门禁重跑一遍
    （install + typecheck + 全量 vitest + web test + build），与 CI 完全重复；
    ④ CI 没有 `concurrency`，同一分支连续 push 会排队跑全部而不是只跑最后一次。
- 决策（按收益排序，**都不削弱门禁**）：
  1. **`concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }`**：同一分支连续 push
     只跑最后一次（旧运行取消，它的结果已经过时）；
  2. **路径拆分**：`ci.yml` 加 `paths-ignore: [docs/**, **.md]`（纯文档 push 不跑全量门禁），
     新增 `docs-guard.yml`（`paths: [docs/**, **.md, .env.example]`）只跑秒级守卫：
     `test/privacyGuard.test.ts`（扫 README / CHANGELOG / `.env.example`，并对全仓库做数字 / openid
     形状检查）+ `test/workflows.test.ts`；一个 commit 里两者都有 → 两个工作流都跑；
     **代码路径一个都不 exclude**（改错这个方向就是回归）；
  3. **CD 复用 CI**：CD 的门禁 job 先记下**实际检出的 commit**（`git rev-parse HEAD` ——
     手动 dispatch 可以指定 `ref`，与 `GITHUB_SHA` 不是同一个），再查
     `ci.yml` 在这个 commit 上有没有绿的 run（`gh api …/actions/workflows/ci.yml/runs?head_sha=…&status=success`）：
     有 → 只做 `pnpm install --frozen-lockfile` + `pnpm build` + `pnpm web:build` + 自证（跳过
     typecheck / 全量 vitest / web test）；没有（或查询失败、或手动 `full_gate=true`）→ 跑**全套**。
     为此 `permissions` 加 `actions: read`（仍然没有任何写权限）；
  4. **流程侧**（用户 2026-10-04 定死）：**本地提交不推送**；代码与文档照样分开提交，但都留在本地，
     **发版时一次性 push** → 一次发版只产生 **1 次 CI（main push）+ 1 次 CD（Release published）**；
  5. `security-audit` 与 Dependabot 收敛到**每周** + 手动 dispatch（本来就已是每周，加守卫钉住）；
     CD 各段 FTP 的 `log-level: verbose → standard`（每轮只传 2 个文件，没必要刷全量 FTP 日志）。
- 理由：门禁的价值在「拦得住」，不在「跑得勤」。同一份内容重复跑三遍不会多发现一个 bug，
  只会让发布变慢、让 run 列表淹没真信号。路径拆分把「守卫」与「全量门禁」分开：文档改动仍然有人拦
  （往 CHANGELOG 里塞真实群号会红 —— 本地按守卫命令实测过一次），但不必等 2–3 分钟。
- 影响：`.github/workflows/{ci,docs-guard,cd-ftp}.yml`、`.github/dependabot.yml`（守卫）、
  `test/workflows.test.ts`（新增 3 条守卫：触发面与守卫分工 / 复用 CI 的回落 / FTP 日志量）、
  `docs/CD.md` 新增 §8「CI/CD 触发策略」（含本地纪律与本地复现守卫的命令）。
- 能力边界与已知代价：
  - **不削弱发布前门禁**：CD 复用的是**同一个 commit** 上 CI 的结论，不是「跳过检查」；
  - 纯文档 PR 若被分支保护要求「CI / test」那个 check，会等不到它（要么给文档守卫也加一条
    required check，要么把文档改动并进代码 PR）——这是路径拆分的固有代价，写在 CD.md §8.2；
  - 本地不推送期间的提交**没有远端备份**，且 CI 只跑最后一次 → **发版前本地必须自己跑全量**
    （`pnpm typecheck` + `pnpm test`；有前端改动再加前端三项）；
  - 「日峰值 47 → ≤15」只能事后看两周的实际 run 数，代码侧只能保证触发面。

## ADR-0068：群里只有「@机器人」与 `/指令` 会被响应；一条消息最多一张卡

- 状态：已实现（**已发版 `0.30.0`**，2026-10-12）—— 见 CHANGELOG 的 `[0.30.0]`；真机验收在 TODO §4.9（R22）
- 背景（用户 2026-10-12 真机反馈）：全量消息模式（群管理里开「接收所有消息」）下，
  **一次发 N 张图片 → 机器人回 N 张常用菜单卡、@ 用户 N 次**。根因两步：
  1. 图片 / 文件 / 语音在官方事件里的正文是**空的**，而 `eventRouter` 的
     「正文为空 → 回主菜单」这条分支本意是「@机器人 但没带内容」，于是每条空正文消息都回一张；
  2. 未绑定用户那张菜单卡里带「尚未绑定…请执行 `/bind qq`」，所以用户的感受就是
     「绑定提醒被触发 N 次、@ 了我 N 次」。
     另一处小问题：首次私信如果**自己就有回复**（例 `/help`），`gatewayRunner` 还会再补一张主菜单
     → 一次来两条卡。
  用户口径：**「非 @机器人 只响应 `/`指令，不响应其他的」**。
- 决策：
  1. **把「被 @」显式建模**：`GroupMessageEvent.mentioned` —— 官方事件类型是
     `GROUP_AT_MESSAGE_CREATE`（**只有被 @ 才会推**），或正文开头剥掉了一个提及前缀
     （全量通道里客户端同样会带 `<@!botid>`）。判据要跟「只剥了不可见字符」区分开：
     图片消息的正文可能只剩一个零宽空格，那不算 @（用 `stripLeadingNoise` 做对照）。
  2. **群里只有两种情况会回卡**：
     - `/` 开头的指令（带不带 @ 都行，沿用「非 @ 指令识别」那条口径）→ 执行并回复；
     - **真的 @ 了机器人**且**这条消息没有命中规则** → 回**常用菜单**（= 绑定提醒那张卡）。
     其余（普通发言、全量模式下正文为空的图片 / 文件 / 语音）**一条都不回**；
     关键词 / 正则审核**照常跑**（命中就静默处置或回处罚卡）—— 那是机器人的本职，不在本次口径内。
  3. **一条消息最多一张卡**：命中规则时机器人本来就要回处罚通知 → 不再叠一张常用菜单
     （用户明确要求「本来就要发送其他内容时不触发，避免多卡刷屏」）。
  4. **私信**：首次交互的引导菜单只在「这条消息自己没有任何产出」时补一次；第一条私信就是指令时
     **不补菜单、也不消耗「首次」标记** —— 用户下次发普通消息时再补（用户选的口径：不刷屏，但引导不丢）。
- 理由：图片本身没有正文，把它当成「@机器人」是误判；而**被 @ 是唯一明确的「人在对机器人说话」信号**，
  官方 AT 事件类型天然可靠，不需要猜昵称（`@昵称` 形式的正文无法可靠识别是不是在叫机器人）。
  「一条消息最多一张卡」是不叠加、不刷屏的硬约束。
- 影响：`src/services/eventRouter.ts`（`GroupMessageEvent.mentioned` + 触发条件）、
  `src/adapters/qqOfficialEventMapper.ts`（区分两种事件类型 + 提及检测）、
  `src/adapters/eventMapper.ts`（JSON 映射器透传 `mentioned`）、
  `src/gatewayRunner.ts`（首次私信只在「这条消息无回复」时补）、
  `test/{eventRouter,fakeEventGateway,qqOfficialEventMapper,qqOfficialGateway}.test.ts`、
  `docs/CONFIGURATION.md`（触发口径表）。
- 能力边界：**不做时间窗去重** —— 用户口径是「非 @ 不响应」，不是「限流」；群里被 @ 多次仍会各回一次
  （每次都是明确的人在 @ 机器人）；私信除首次外不再主动推菜单。全量模式下的图片**不再**触发任何回复
  （也不会因此漏掉审核：图片没有正文可审）。

## ADR-0069：自检（`--check`）全程只读 —— 补超管默认订阅挪出自检路径

- 状态：已实现（**已发版 `0.30.0`**，2026-10-12）—— 见 CHANGELOG 的 `[0.30.0]`；真机验收在 TODO §4.8 第 6 条
- 背景：`node dist/main.js --check` 是重启前的自检（层 4A）：只跑到「模块加载完成」就退出，用退出码
  告诉 `scripts/respawn.mjs` 这份构建能不能起来。但 `runtime.load()` 里有一笔**写库** ——
  「给现有超管补默认通知订阅」（`NotificationService.seedSuperAdminDefaults`，走写队列、
  `finishStartupCheck` 时 flush）。真机实测：一次 `--check` 给 `notification_subscriptions` 插了 6 行。
  影响看不出来（订阅行本来就是幂等的「默认开」），但它让「自检 = 只读演练」这句话不成立，
  排查启动期怪异现象时容易误判（ADR-0066 当时把这条明确排除在「导入器不写库」之外，记在 TODO §2）。
  同一笔写库还会被**只读巡检**进程（`pnpm admin:api` 那份装配）带上。
- 决策：
  1. **`load()` 只读**：把补订阅从 `load()` 里删掉（`load()` 只做读库 + 内存装配）；
  2. 新增 `Runtime.seedSuperAdminNotifications()`（显式、可测、幂等）：权限 / 通知模块正常时补一次
     并返回补了几行；模块降级时返回 0（不抛、不拦启动）；
  3. **由 `main.ts` 在自检早退之后**调用它，并紧接着 `await runtime.flush()` 落库（写队列不 flush 就丢）；
  4. `startupCheck.ts` 的注释同步改成「自检只读」，并写清**两笔**启动副作用都不在自检里：
     `.env` 热改项的一次性导入（ADR-0066）与本条的补默认订阅。
- 理由：自检要回答的问题只有一个 ——「这份构建能不能起来」。它跑的是真实 `load()`（`--check` 的价值
  就在这里），所以**凡是写库的启动副作用都必须排在它之后**，否则「自检」会悄悄改变运行状态。
  顺带把只读巡检那条路也修干净了。
- 影响：`src/runtime.ts`（`load()` + `seedSuperAdminNotifications`）、`src/main.ts`（调用点 + 注释）、
  `src/startupCheck.ts`（注释）、`test/startupCheckReadOnly.test.ts`（新：只跑 `load()` 不写订阅行、
  显式调用才补且落库幂等）、`test/runtimeWiring.test.ts`（守卫：`load()` 里不许出现补订阅、
  `main.ts` 的调用必须在自检早退之后且紧邻 `flush()`）、CHANGELOG、TODO §4.8 第 6 条
  （真机验收加上「订阅表行数也前后一致」）。
- 能力边界：`--check` 仍然会**读**库、跑迁移检查、加载班级库 —— 只保证「不写持久化状态」
  （自检自己的产物 `data/startup-check.json` 与日志除外）。「有没有别的写路径」由真机
  §4.8 第 6 条的「前后对比行数」兜底。

## ADR-0070：`/stop` 临时停机 / 静默 —— 突发 bug 时的「先摁住」开关

- 状态：已实现（**已发版 `0.30.0`**，2026-10-12）
  —— 见 CHANGELOG 的 `[Unreleased]`；真机验收在 TODO §4.10（R23）
- 背景（用户 2026-10-12 提出）：机器人出 bug 时（乱发消息 / 误处罚 / 刷屏）需要**立刻让它停手**，
  而当时只有两个办法：`/restart`（重启后还是同一份代码，往往照旧）或登服务器 `pkill`
  （难操作、没审计、还可能忘了它起没起来）。用户口径：`/stop` 可以**直接停进程**，也可以
  **静默 XX 时间**（可为永久、手动恢复）；静默期间**除超管外不回复任何消息**，
  所有群聊 / 私信功能静默。
- 决策：
  1. **两种模式，一个恢复入口**：`/stop` = 立即停机（进程优雅退出、**不自启**）；
     `/stop <时长|forever>` = 静默；`/start` = 恢复（等价卡片上的「立即恢复」按钮）；
  2. **状态持久化** `data/stop-state.json`：静默必须跨重启生效 —— 否则一次部署重启就把它
     恢复成「在服务」了。到期判断**只读现算**（不需要定时器，也满足 ADR-0069 的「`load()` 只读」），
     「清停机留痕」放在自检早退之后（`main.ts`）；
  3. **静默 = 三层闸门**（只挡一层都不够）：
     ① **事件层**（`gatewayRunner`）：非超管的事件**完全不处理** —— 不回复、不审核、不处罚、不推送；
     ② **出站层**（`RichMessageSender.sendGuard`）：群聊**一律不发**、私信只发给平台超管
     （拦下时回 `ok:true` + `mode:"none"`：这是「按策略不发」，不是发送失败）；
     ③ **周期任务**：会发消息的四项停跑（定时发言 / 活动提醒 / 申诉轮转 / 入群对账）；
     保留期清理、部署监测、包安装器照跑 —— 停掉反而有害（该清的隐私数据要清、部署要能落地）；
  4. **超管仍可用**：事件层与出站层都对平台超管放行，否则没人能 `/start` 恢复；
  5. **指令面**：`/stop` / `/stop <时长>` / `/start`，仅全局超管、**只走私信**（群里发则结果私信 +
     群里静默），每个动作写审计（`platform_silence` / `platform_stop` / `platform_resume`）；
     `/status proc` 多一行「停机 / 静默：静默中（到 …）」，`/help stop` 有完整说明。
- 理由：突发 bug 的第一需求是「先让它别说话」，不是「换个版本重启」—— 重启往往还会踩同一个 bug。
  把「停手」（静默，进程还在、能收超管指令）与「停进程」（停机，彻底退出）分成两件事，
  代价与恢复方式都写清楚，比让人 SSH 上去 `pkill` 可控得多。
- 影响：新 `src/services/stop.ts`、`src/services/commands/stopCommands.ts`；
  `src/gatewayRunner.ts`（事件闸门）、`src/services/richMessages.ts`（`sendGuard`）、
  `src/runtime.ts`（装配 + 出站规则 + 回调 renderer + `stopStateFile`）、
  `src/main.ts`（停机钩子 + 任务闸门 + 启动留痕）、`src/services/adminCommands.ts`、
  `src/services/commands/{context,statusCommands}.ts`、`src/services/helpTopics.ts`；
  测试 `test/stop.test.ts`（8 条）与 `test/commands/stop.test.ts`（13 条）；
  `docs/COMMANDS.md`（指令表 + 一节说明）、`docs/OPERATIONS.md`（应急 SOP）、CHANGELOG、TODO。
- 能力边界：静默**不是关机** —— 进程仍在收事件（否则没法恢复），只是把非超管的丢弃；
  停机**不自启**，要人工或你自己的守护进程拉起；静默**不清理任何数据**；
  静默期间 `/stop`、`/start`、`/status proc` 这类超管指令照常可用（这也是唯一的运维入口）。

## ADR-0071：SQLite 备份改成 `VACUUM INTO` 单文件原子快照

- 状态：已实现（**已发版 `0.30.0`**，2026-10-12）—— 见 CHANGELOG 的 `[0.30.0]`；真机演练在 TODO §2 的 D8-b
- 背景：`backupSqliteDatabase`（`/migrate` 前的自动备份 + 运维手工备份）原来是「先拷 `.db`、
  再拷 `-wal` / `-shm`」。WAL 模式下这两次 copy 之间若有写入 + checkpoint，就可能出现
  `.db` 比 `-wal` 新（等于把 WAL 回放到一份更新的主库上）；D8-a 本机演练证明**常规情况**
  能完整恢复，但严格说它不是原子快照（TODO §3 的记录项）。
- 决策：
  1. **首选 `VACUUM INTO`**（SQLite ≥ 3.27；Node 24 内置的 `node:sqlite` 满足）：源库用**只读**
     连接打开，写出一个**全新的单文件**快照 —— 一致（含 WAL 里尚未 checkpoint 的提交）、
     不需要 `-wal` / `-shm` 跟着走、源库一个字节都不动；
  2. **兜底**：老 SQLite 或「那份文件根本不是 SQLite」时，退回原来的「拷 .db + -wal + -shm」，
     并在 `BackupResult.mode` / `detail` 里**如实标注「不是原子快照」**——能力边界要可见，
     不能让人以为每一份备份都是干净快照；
  3. 按 `VACUUM INTO` 的硬要求处理目标：**文件必须不存在**（文件名本来就带时间戳才安全），
     失败时先清掉可能残留的半个文件再兜底；路径按 SQL 字符串字面量转义（单引号翻倍）。
- 理由：备份的价值全在「恢复得回来」。原子快照把「线上库正在写」这个常见情况从
  「可能拿到不一致的快照」变成「一定一致」，而且恢复只需要一个文件（少一类操作失误）。
  代价：依赖 SQLite ≥ 3.27（有兜底）、备份期间要把库读一遍（原本也要拷一遍）。
- 影响：`src/services/dbBackup.ts`（改 async + 新增 `mode`）、`src/runtime.ts` 的 `backup` 依赖、
  `test/dbBackup.test.ts`（重写 7 条）、`docs/OPERATIONS.md` 的「备份与恢复（SQLite）」一节。
- 能力边界：PostgreSQL 仍不做文件备份（请 `pg_dump`）；内存模式没有可备份的文件；
  兜底（copy）**不是**原子快照，卡片 / 日志会写明；恢复仍然**必须先停服务**。

## ADR-0072：全局规则的「已覆盖」= 显式配过的字段（持久化只落显式项）

- 状态：已实现（**已发版 `0.30.0`**，2026-10-12）—— 见 CHANGELOG 的 `[0.30.0]`；真机确认在 TODO §4.11（R24）
- 背景（TODO §3 的记录项）：全局规则卡「种子默认」的覆盖展示**重启前后不一致** ——
  `setDefaultOverride` 把**整行快照**（含从种子默认继承来的值）写进 `group_configs.__default__`，
  重启后 `load()` 里 `overriddenFieldsOf(整行)` 就把所有 SQL 列都算成「显式覆盖」，
  于是 `/rules all` 的覆盖率总览与后台规则页会虚报一堆根本没配过的字段（生效值没错，纯展示）。
  同源的另外两个问题：`clearFields(__default__)`「整份重建」显式集合，会把别的显式覆盖
  从展示里抹掉（重启后又冒出来）；清关键词时把**种子关键词写回关键词表**，`findAll()` 会把它
  当成显式覆盖 —— 单独清关键词时更糟：`sqlTargets` 为空、一个字都没落库，重启后清掉的关键词又回来。
- 决策（生效值完全不变，只让「显式集合」准确）：
  1. `setDefaultOverride` **只落显式字段**（`overriddenDefault ∪ 本次设置`），其余列留 NULL。
     `load()` 从种子默认起算再叠这份集合，结果与整行快照完全一致 —— 所以这是「纯持久化瘦身」；
  2. `clearFields(__default__)` 只从显式集合里**删掉被清的字段**，不再整份重建；
  3. 清关键词 = **删空**关键词表（值回落种子关键词），且不依赖 `sqlTargets` 是否为空；
  4. `load()` 把构造函数种子字段重新加回显式集合（重启后它们仍算「显式」）。
- 理由：展示必须能回答「这一项到底是我配过、还是它跟着默认走的」—— 这是运维排错的第一问。
  用「值非空」猜「配过没有」在继承体系里天然不成立，所以把**显式集合本身**作为持久化口径。
- 影响：`src/services/groupConfig.ts`（`setDefaultOverride` / `clearFields` / `load`）、
  `test/groupConfigDefaultPersistence.test.ts`（新，4 条「重启前后一致」）、
  `test/groupConfig.test.ts`（更新一条被旧实现带偏的期望：清掉一个字段不影响**别的**显式覆盖）、
  `test/helpers/fakeGroupConfigRepositories.ts`（`replaceKeywords([])` 与真实 SQL 对齐：删空 = 没有行）。
- 能力边界：**老库**里已经写下的整行快照在下一次写入（`/rules set` 或「恢复本页继承」）之前，
  重启后仍会多列几项；写一次就自愈。清空关键词在真源上等于「没有那一行」，
  所以**无法**用「显式配了一组空关键词」去覆盖种子关键词 —— 与种子默认一致时本来也没有区别。

## ADR-0073：包安装器的替换根必须显式（「报成功却没换产物」的事故）

- 状态：已实现（**已发版 `0.30.1`**，2026-10-12）
- 背景（真机事故，0.30.0 发布时暴露）：`DeployInstallerOptions.root` 原本**可选**、缺省
  「状态文件的上一级」，而状态文件缺省是 `data/deploy-state.json` ⇒ 生产装配（`main.ts`）
  没传它时 `root` 变成 **`data`**。于是 `swapTargets("data", …)` 把整目录替换做在
  `data/dist`、`data/web/dist`、`data/scripts`（还有 `data/package.json`、`data/pnpm-lock.yaml`）上，
  **现役 `dist/` 一个字节都没动** —— 但安装器照常写 `applied=0.30.0` + 归档 + 回执 +
  「deployment applied」日志。
  更隐蔽的是：三道自检（旧进程退出前的预检、助手那道、新进程自己）读的都是**没被动过的旧 dist**，
  所以**全部通过**，没有回滚、也没有任何报错。最后是 `/status proc` 里「运行 0.29.1 / 记账 0.30.0」
  这个**显示矛盾**把它露出来的（见版本口径修复那一节）。
- 为什么单测没抓到：所有单测都**显式传了** `root`（临时目录）—— 只有生产装配漏传，
  于是「缺省值」这条路径**从来没被测过**。教训：生产接线里的默认值要么别存在，要么被测试覆盖。
- 决策（四道护栏）：
  1. `DeployInstallerOptions.root` → **`deployRoot: string`，必填、无缺省**：让 tsc 逼每个调用方
     说清「要替换的是哪个根」（生产 = `process.cwd()`，单测 = 临时目录）；
  2. `swapTargets` **缺目标即抛**（原来 `existsSync(staged)` 不成立就 `continue`）：产物包必须
     含 `dist` / `web/dist` / `scripts`，任一缺失 → 这次部署失败并留证（「空替换 / 半套产物」
     不可能再被当成成功）；
  3. **换完对着现役产物再自证一次**（`verifyBuildInfo(join(root, "dist"))`）：报成功之前必须证明
     「现役 `dist` == 这份包」—— 把「换错了地方 / 换了一半 / 换完被改过」全挡在回执之前；
  4. 守卫测试：`main.ts` 必须写 `deployRoot: process.cwd()`、选项必须必填、包缺目标必须被拒
     且现役产物不变。
- 运维后果（重要）：**已经在跑旧版的机器，首次升级必须走逐文件模式**（CD 的
  `workflow_dispatch` + `mode=files`）—— 旧进程里的老安装器仍带这个 bug，包模式还会
  「报成功但没换」。升级到修复版之后包模式才真正可用；判断是否真的换了：`/status proc` 的
  **运行版本**必须变成新版本，而且 `data/` 下**不该**再出现 `dist/`、`web/`、`scripts/`、
  `package.json`、`pnpm-lock.yaml`（那是老 bug 的残迹，需要手工清掉）。
- 影响：`src/services/deployInstaller.ts`、`src/main.ts`、`test/deployInstaller.test.ts`、
  `test/runtimeWiring.test.ts`；CHANGELOG 的 `[Unreleased]`（P0 修复）。
- 能力边界：`data/`、`.env`、`logs/` 仍然不在替换面里；本次事故留下的 `data/dist` 等目录
  **不会再被读**，但会误导排查，建议清理；回滚目标仍来自 `data/packages/` 的归档（与替换根无关）。

## ADR-0074：群内响应门槛 = 本群审核员（120）起，成员消息「只审不回」

- 状态：已实现（**已发版 `0.30.2`**，2026-10-15）—— 见 CHANGELOG 的 `[0.30.2]`；真机验收在 TODO §4.12（R25）
- 背景（用户 2026-10-15 口径）：「**不响应群审核员以下人的消息。审查还是要的。**」
  「**直接不允许使用级别的**」「**不回复任何消息（命中处罚除外）**」。
  上一版口径（ADR-0068）已经把群消息收窄成「只有 `/指令` 与 `@机器人` 会被响应」，
  但**任何人都能触发**：普通成员 `@机器人` 会拿到常用菜单，发 `/menu` `/help` `/appeal`
  也照常回卡 —— 大群里等于把一个自助客服摆在群里，噪声大，也容易被当成「谁都能指挥机器人」。
- 决策：
  1. **门槛**：群消息在**指令分发之前**先判 `meetsInGroup(userId, groupId, Moderator)`
     （本群审核员 120 起；群管理员 130 / 本群超管 140 / 平台档 210–240 按 +100 折算后天然满足）。
  2. **只审不回**：审核员以下的**任何**群消息 —— `/指令`、`@机器人`、普通发言 —— **一条都不回**，
     也**不回「权限不足」**：级别不够就是**不允许使用**，静默即可（否则又变成一种刷屏）。
  3. **唯一例外是审查**：这些消息**照旧**过 `MessageGuardService` —— 关键词 / 正则命中仍然
     警告 / 撤回 / 禁言 / 拉黑并推处罚卡（那是机器人的本职，不是「响应消息」）。
     顺带堵掉一个口子：`/` 开头的消息原来一律当指令、**跳过**关键词判断，成员发 `/违禁词`
     就能绕过审核；现在成员的消息无论长什么样都要过审。
  4. **私信与按钮不受影响**：门槛只作用于**群消息**。成员的自助入口（`/help` `/menu`
     `/profile` `/appeal` `/activity`）改到私信；群内报名走活动卡上的「报名」按钮 ——
     `INTERACTION_CREATE` 是回调不是「消息」，且回调内部各自还有权限校验。
- 理由：群是**公告面**（机器人必须说的话 + 定时发言 + 处罚通知），私信才是**操作面**；
  把响应面收缩到审核员及以上之后，群里的机器人输出只剩「必须」与「配置好的」两类。
  判据用**档位**而不是「是不是群主 / 群管理员」：机器人自己的权限模型（`/perm grant mod`）
  才是唯一事实来源，官方身份在事件里也不可靠可得。
- 影响：`src/services/eventRouter.ts`（新增必填依赖 `GroupLevelGate` + 门槛分支）、
  `src/runtime.ts`（生产接线显式传 `permissions`）、
  `src/services/helpTopics.ts`（`/help`、`/menu`、`/myperm` 写明门槛与「走私信」）、
  `test/{eventRouter,runtime,runtimeWiring}.test.ts`、`docs/CONFIGURATION.md`（触发口径表）、
  `docs/COMMANDS.md`。
- 能力边界：
  - **没有例外名单**：成员在群里的一切消息都归零（申诉也一样 —— 请私信，或直接点处罚卡上的
    「我要申诉」按钮）；
  - **审核员及以上没有任何新增能力**：只是把原来的行为对他们保留；
  - **门槛只看发送者在本群的档位**，与消息内容、场景无关（未绑定群 / 未绑定 QQ 的判定照旧在后面）；
  - 处罚卡的「我要申诉」按钮**照常给**（ADR-0074 不改变处罚流程，只改变「谁能触发响应」）。

## ADR-0075：重构为「分层 + 功能模块」，指令与回调由模块自己声明

- 状态：已采纳（2026-12-22，已合入 main）
- 背景：业务代码平铺在 `src/services/`（72 个文件）与 `src/services/commands/`，没有边界约束。
  指令层所有函数都接收同一个含三十多个服务的上下文，等于任何指令都能碰任何东西；
  加一条指令要同时改分发 `switch`、门面类、`runtime.ts` 的回调表、标题表、闸门表；
  `core` 与 `db` 会反向引用 `services` 与 `adapters`，类型层面有 6 处循环依赖。
- 决策：
  1. 分层 `kernel → infra → bot → modules → adminApi → app`，只能向下引用；
  2. 业务按功能拆成 17 个模块，模块之间有固定的先后顺序，只能引用排在前面的；
  3. 每个模块用 `BotModule` 声明自己的指令与回调，`CommandRouter` 统一做闸门、绑定检查与卡片兜底；
  4. 每个模块只声明自己需要的依赖（`context.ts`），删除全局上下文与 `AdminCommandService` 门面；
  5. 依赖方向写成测试（`test/architecture.test.ts`），违反就红，不设豁免名单。
- 没有选「从零重写」：现有 1499 个测试覆盖了大量真机踩过的坑，全部保留作为行为基准，
  在它们持续通过的前提下逐块重写。
- 兼容性：指令、按钮、配置项、数据库 schema 与部署入口（`dist/main.js`、`dist/adminApi/*.js`）都不变。
  唯一可见差异：没有自带卡片的结果用中文别名触发时，兜底卡片标题与英文指令名一致（原来是「指令结果」）。
- 历史条目里的旧路径（`src/services/…`、`src/adapters/…`、`src/core/…`）不回改。

## ADR-0076：私信里没写群号时，按「我管理的群」缺省

- 状态：已实现（**已发版 `1.0.0`**，2026-12-22）
- 背景（用户 2026-10-12 提出）：ADR-0074 之后操作面都在私信，但私信里每条群指令都要手写群号，
  不写只回一句「请提供群号」；`/announce` 在私信里完全不能用。
- 决策：
  1. 候选群 = 发起人达到该指令门槛的群；只有一个就直接用，没有就保持原来的提示；
  2. 有多个时，查看类（`/status` `/pending` `/export`）回汇总卡，操作类
     （`/rules` `/punish` `/perm` `/sync` `/announce`）回选群卡，**绝不替人猜一个群去执行**；
  3. 卡片按钮就是带群号的同一条指令（`cb:cmd:run:/pending 654321`），不新增回调命名空间，
     权限、闸门与审计和手输完全一致；
  4. 全局超管私信裸发 `/rules` 保持原行为（全局规则），另加「选择群」入口。
- 影响：`src/bot/groupScope.ts`（唯一判断处）、`CommandHelpers.manageableGroups`、上述八条指令。
- 能力边界：只处理「没写群号」；写了其他参数却漏写群号（如 `/rules set warning …`）仍然报错，
  `/announce` 除外（只管一个群时动作可以省略群号）。

## ADR-0077：入群申请「一条只处理一次」，补漏的申请要通知到人

- 状态：已实现（**已发版 `1.0.0`**，2026-12-22）
- 背景：审批先调官方、成功后再改本地，两步之间没有保护：两个审核员同时点、事件重投、
  对账或过期恰好发生在中间，都会出现「官方已处理、本地状态不对」。另外，定时对账补进来的申请只进队列，没人收到通知。
- 决策：
  1. `JoinAuditService.whileReviewing` 在官方接口返回前独占这条申请：第二个处理者得到 `JoinReviewConflictError`
     （管理 API 返回 409），过期与对账跳过它。单进程内存标记即可，不落库；
  2. 自动规则只处理「待审批且没人在处理」的申请；重投的事件沿用已有结论，不推送；
  3. 同步发现的新申请（`/sync`、管理后台、定时对账）与实时事件共用 `processJoinRequest`：先按黑名单与群规则自动处理，
     需要人工的再推送（用户 2026-12-22 选定「也自动处理」）。官方列表里没取到回答时不按规则自动拒绝，改为人工；
  4. 官方列表翻页到上限仍没拉完时跳过对账；
  5. 写给申请人的拒绝理由与审核意见分开（`rejectReason`），不带自定义正则；
  6. `join_requests.reason` 永远是申请人的回答，审批理由只在审计日志里。
- 影响：配置项与数据库结构不变。旧记录里已被覆盖的回答无法恢复。

## ADR-0078：管理后台两种外观可切换，样式改用 Tailwind 3

- 状态：已实现（**已发版 `1.0.0`**，2026-12-22）
- 背景：用户觉得重写后的界面不好看，要求抛开原有框架做现代化设计；看过三种设计稿后选了两种，并要求可切换。
- 决策：
  1. 保留 Vue 3：请求层、会话与权限判断都有测试，换框架不会让界面更好看，只会增加风险；
  2. 手写 CSS 换成 **Tailwind 3**，图标用 Lucide。不用 Tailwind 4：它依赖 `@layer`、`@property` 等较新特性，
     手机上常在 QQ 内置浏览器里打开后台，内核旧时整页会没有样式；
  3. 外观（`data-look`：`sky` 浅蓝卡片 / `mono` 黑白双栏）和明暗（`data-theme`）只换 `styles.css` 里的变量和少量外壳布局，
     页面代码只有一份；摆法真正不同的是「等人处理的一批事」（`QueueBoard`）和工作台；
  4. 弹窗、菜单、下拉继续用浏览器自带元素，不引组件库；
  5. 两项设置只记在浏览器本机，不写后台。
- 补充（2026-12-22，用户要求「更加现代化」「显示条目更直接，易用」，已随 `1.1.0` 发版）：按人和时间记的列表
  （处罚、黑名单、投递、审计）用 `RecordList` + `RecordRow`，一条写成一句话；对照着看数值的（配置、身份、报表）仍用表格。
  审计动作码的中文在 `web/src/lib/auditAction.ts`，后端新增动作时要一起补，漏了会显示原始动作码。
- 影响：只改 `web/`，接口、权限与二次确认不变。工作台多请求一次 `/api/reports`（近 7 天，群管理员起）。

## ADR-0079：入群回答对照索引灵活识别，拿不准就转人工

- 状态：已实现（**已发版 `1.1.0`**，2026-12-22）
- 背景（用户 2026-12-22 提出）：「识别入群申请更智能，用本地的索引，但是要更灵活，写明拒绝理由」。
  原来只认与索引一致的班级名，`22级材化11班`、`软工2301` 都算没写，开着「不符合就拒绝」时会误拒。
- 决策：
  1. 新增 `answerRecognizer.ts`，把回答归到索引里的班级，并给出把握程度：`exact` / `inferred` / `uncertain` / `none`；
  2. 简称按「首字相同、其余字按顺序出现」匹配，**必须带完整的年级和班号，且全库唯一**才算 `inferred`；
  3. `uncertain` 不自动通过也不自动拒绝；`inferred` 可以满足要求，但不能作为拒绝的依据（名单不符、命中即拒绝都转人工）；
  4. 年级在索引范围内、像班级却对不上的写法也算 `uncertain`：可能是索引不全，不能告诉申请人「没有这个班」；
  5. 拒绝理由只说申请人自己写的内容，不透露索引里的班级、学院名单与正则；审核员没写理由时复用同一份。
  6. 用真实索引（892 个班）试过一轮后补上：专业名里的括号标注（`[3+4]`、师范）单独比对，漏写时只算推断；班号前的字母（`计算机Z`）同样处理；
     班级前面连着的字必须是姓名、引导语或本班的学院 / 专业，否则（「建筑电气2211」）不能只看后半截；
     简称连着出现在别的专业名里时不算唯一（「智能」同时像「智能建造」和「人工智能」）。
- 没有用模型识别：回答会离开服务器，且结果不可复现（E3 仍暂缓）。
- 影响：配置项与数据库结构不变。`/profile set` 仍按规范名与别名识别，不猜简称（那是写入资料，要求准确）。
- 能力边界：索引里没有学生名单，只能核对班级是否存在。

## ADR-0080：管理后台显示 QQ 昵称和头像，昵称从事件里顺带记

- 状态：已实现（**已发版 `1.1.0`**，2026-12-22）
- 背景：后台只显示 QQ 号或短码，认不出是谁。官方「获取群成员信息」接口能查昵称，但只对白名单机器人开放（错误码 11253），也不返回头像。
- 决策：
  1. 昵称取自群消息 / 私信的 `author.username`（没有时用群名片）和入群申请的 `username`，记进 `user_public_profiles`；
     同步官方申请列表时，已在队列里的申请也补一次。内容没变时一天最多写一次库；
  2. 头像优先用官方事件给的 `author.avatar`；没有就按「AppID + openid」拼 `q.qlogo.cn/qqapp/…` 的地址。
     这个地址官方文档没写，随时可能失效，所以前端加载失败时退回首字头像；
  3. 图片由浏览器直接加载，不经机器人中转、不存图；请求不带来源页地址；
  4. `AdminApiEntityRef.label` 的取值顺序不变，昵称和头像是另外两个可选字段；群里的卡片和指令不使用它们；
  5. 按审计保留期清理，`/data` 的匿名化与导出都包含这张表。
- 能力边界：群没开「接收所有消息」时，机器人只看得到 @ 它的消息，其他人的昵称要等申请入群或私信才有。群名和群头像没做：群资料接口同样要白名单。

## ADR-0081：自动发布改用 SFTP，取代 FTP

- 状态：已实现（**已发版 `1.1.0`**，2026-12-22）。取代 ADR-0057 / ADR-0065 里「经 FTP 上传」的部分；两个文件、标记最后落地、机器人侧的校验与替换不变。
- 背景：服务器重装后没有 FTP 了，1.0.0 的自动上传因此失败。FTP 还要另开一段被动端口，之前也多次卡在这里。用户同意改用 SSH 上传。
- 决策：
  1. 用系统自带的 `sftp`，不引第三方 Action，少一个能接触凭据的依赖；
  2. 服务器上用专用账号：只能 SFTP，chroot 到投递目录，只能写 `incoming/`。私钥泄露时，对方登录不了，也读不到程序和 `.env`；
     但仍能投递安装包，所以私钥只放 GitHub 的 Environment，机器人应用前会先私信超管并等宽限期；
  3. 固定主机指纹，对不上就不连；
  4. 文件先传成 `*.part` 再改名；重发同一版本时先删旧标记；
  5. 去掉 `mode=files`（逐文件上传）：它需要写整个程序目录，与第 2 条冲突。首次安装改为手工解包，见 OPERATIONS.md。
- 影响：`ftp-sync-state-*.json` 不再产生。机器人清理这类旧文件的代码保留，老服务器上可能还有。
- 能力边界：部署包仍不含依赖。生产依赖升级时要在服务器上另外安装。

## ADR-0082：关键词按上下文判断，碰巧包含的不算

- 状态：已实现（随 `1.2.0` 发版）
- 背景（用户 2026-12-22 提出）：「关键词降低误识别，更准确」。原来只要消息里包含关键词就处罚，
  `ad` 会命中 `download`，「代考」会命中「近代考古」，@ 某人时的 openid 也会碰巧命中短词。
- 决策：
  1. 短字母词按整词、短数字按整串匹配；后面直接跟账号（`vxabc123`）、整串重复（`sbsb`）、复数仍算命中；
  2. 2–3 个汉字的词用 Node 自带的 `Intl.Segmenter` 断句，前后两头都切在别的词中间时算**疑似**：
     只写审计、不处罚。不直接放过，是因为「代办证书」里的「办证」也会被切成这样；
  3. @ 与表情标记不参与关键词匹配；关键词本身在写标记（如 `<@`）时除外；
  4. 新增「例外词」（`keywordExceptions`），用来放过程序判断不了的情况，如「操」与「体操」；
  5. 正则完全不变，需要更宽的匹配时用正则。
- 影响：例外词存在 `group_settings`，不用改表。已有关键词不用重新配置。
- 能力边界：短字母词夹在更长的拼音或单词里（`nima` 遇到 `caonima`）不再命中，要另外加词或用正则；
  单个汉字没法靠断句判断，只能配例外词；断句结果随 Node 自带的词典变化。

## ADR-0083：机器人自己定时备份 SQLite

- 状态：已实现（随 `1.2.0` 发版）
- 背景：以前只有 `/migrate` 前会备份一次，平时靠人手动。服务器在 2026-12 重装时，库和备份一起没了。
- 决策：
  1. 挂在统一调度器上，默认每 24 小时一份、留最近 7 份，两个数都是热配置，间隔设 `0` 关闭；
  2. 是否到期看磁盘上最新一份的时间，不看进程启动时间，频繁重启不会多备，也不会一直不备；
  3. 只用 `VACUUM INTO`，失败就记错误日志、保留旧备份，**不**像 `/migrate` 那样退回文件拷贝：不一致的副本会把好的旧备份挤掉；
  4. 先写临时文件再改名；只清理文件名带 `-auto_` 时间戳的，人放进目录的文件不动；文件权限 600；
  5. `/status proc` 显示最近一份，超过两个间隔没备就标 ⚠️。
- 没有用系统定时任务：那要在每台服务器上另配，而且不会出现在机器人的状态里。
- 影响：备份时会短暂占住进程，实测 65 MB 的库约 0.14 秒。PostgreSQL 不受影响，仍用 `pg_dump`。
- 能力边界：备份和库在同一块盘上，防不了磁盘损坏和重装，异地副本要另外做。
  `/data` 删除或匿名化的内容，在旧备份被清掉之前（默认约 7 天）仍在备份里。

## ADR-0084：私信常见问答，全平台一份、只按文字匹配

- 状态：已实现（随 `1.2.0` 发版）
- 背景：成员私信机器人问「怎么报名」这类问题时得不到回应，用户要求能在后台写好问答自动回复（TODO N9）。
- 决策：
  1. 问答**全平台一份**，由平台超管维护。私信里没有「哪个群」，官方的群成员列表又要白名单，按群配置会答错群；
  2. 只比对文字，不用 AI：整句相同优先，其次关键词，关键词更长的优先，分不出来就列出来让对方选。
     关键词复用 ADR-0082 的整词判断，`ad` 不会命中 `download`；
  3. 指令优先于问答；没匹配时保持原样（首次私信推菜单，之后不回），一条消息仍然最多一张卡；
  4. 群里照旧不回应成员（ADR-0074）；
  5. 提问内容不保存、不进日志；审计只记哪条问答被改，不记回答全文。
- 影响：新增表 `private_faqs`，旧版本读不到它也不受影响。
- 能力边界：同义但没写进关键词的问法匹配不到，要靠补关键词。

## ADR-0085：群投票靠按钮回调，点击只用回应码答复

- 状态：已实现（随 `1.2.0` 发版）
- 背景：用户 2026-12-22 选定「群投票：点按钮投票，自动统计」。平台不能修改已发的卡片，
  而原来的按钮流程是「点一下、回一张新卡」，几十人投票就会刷几十张卡。
- 决策：
  1. 按钮回调新增一种 `decide`：先处理，再用官方的回应码（0 成功、1 失败、2 频繁、3 重复、4 / 5 无权限）回应点击，
     需要时才发卡。投票只回码，不发消息；
  2. 每人每个投票一行选票，主键保证一人一票；截止前可以改选，点错了能改；
  3. 票数靠「看票数」主动查，群里 30 秒内只发一次；票数卡带着投票按钮，旧卡被刷上去后也能接着投；
  4. 投票卡必须带按钮，发送时用 `requireKeyboard`，不降级成没有按钮的卡。之前被判定「不支持按钮」也会再试一次，
     权限刚开通不用重启；
  5. 到期先把「已结束」落库再公布结果。崩溃时宁可漏发（`/vote show` 能查），不重复发；
  6. 发起和结束写审计，投票不写：审计里不留谁投了什么。
- 影响：新增 `polls`、`poll_votes` 两张表，启动时自动建。选票接入 `/data` 与保留期清理。
- 能力边界：官方文档没写客户端对非 0 回应码显示什么，要真机确认（ACCEPTANCE 的 J70）。
  投票不是技术上的匿名：数据库里存着投票人的内部 ID，只是不展示。

## ADR-0086：报名附加问题在私信里逐题回答，答案单独存表

- 状态：已实现（随 `1.2.0` 发版）
- 背景：用户 2026-12-22 选定。报名时要多收组别、尺码等信息，原来只有一个自由备注，导出后要人工拆。
- 决策：
  1. QQ 按钮不能输入文字，所以一次只问一道：选择题点按钮，填空题用「只填进输入框」的指令按钮。
     没有拦截私信里的普通文字当答案，否则会和指令、其它私信功能抢消息；
  2. 答完才报名，没答完的只留在内存里 30 分钟，不落库：没报上名就不该留下个人信息。代价是答题期间不占名额；
  3. 题目存 `activity_settings`，答案存新表 `activity_answers`，键是「活动 + 人」。候补转正时不用搬，取消报名时整行删；
     不给老表加列，旧版本读新库不受影响；
  4. 答案带着题目文字保存，不存序号。题目改过之后旧答案不会错位，导出时另成一列；
     按钮里带题目指纹，改题后旧按钮的点击不算数，重新问；
  5. 答案按个人信息对待：群里不显示，脱敏名单清空，`/data` 能导出和匿名化。保留期跟随报名记录；
  6. 名单里报名人自己填的内容以 `=`、`+`、`-`、`@` 开头时前面加单引号，避免被表格软件当公式执行。
- 能力边界：最多 5 道题；选项最多 10 个字，且要排得进 4 行按钮。改题不会让已报名的人补答。

## ADR-0087：刷屏、广告与屡犯加重，默认都关

- 状态：已实现（随 `1.2.0` 发版，未在真实群里验证）
- 背景（用户 2026-12-22 选定 TODO 的 N2–N4）：原来只认关键词和正则，连发、外链、分享卡片都管不到，处罚也不分初犯和屡犯。
- 决策：
  1. 三项都默认关，全局规则 + 单群覆盖沿用 `group_settings`，不改表结构；
  2. 审核员、「不审核的成员」、群主、QQ 群管理员和其他机器人不受影响（后三类看事件里的 `member_role` 和 `bot`）；
  3. 刷屏只在内存里记时间、消息 id 和正文哈希，重启后从头数；按**发送时间**算，断线重连补发的旧消息不会误判。
     处理后 10 秒内的消息算同一波，只补撤回，不重复处罚。默认 10 秒 12 条，是因为一次发 9 张图就是 9 条；
  4. 广告分「确定」和「疑似」。`ASP.NET` 这类像产品名的、像日期的数字、群相册卡片等算疑似，只写审计。引用别人的话不看，合并转发的内容要看；
  5. 放行网址按域名比对，子域名一起放行；`qm.qq.com` 是加群链接，放行 `qq.com` 不会连它一起放行；
  6. 「只查新人」用进群记录（ADR-0088）和入群申请通过的时间，取较晚的。都查不到的当作老成员，不处理；
  7. 屡犯直接数处罚记录：开启后，仅警告也建记录（可申诉，不推送审核员），已解除的不算。
     开启后撤回仍按原来的设置，警告 / 禁言 / 踢出改由次数决定，不自动拉黑；一分钟内连续违规算一次，免得本人还没看到提醒就连跳几级；
  8. 群里的通知只写「刷屏」「外部链接」这样的类别，不写网址、群号。处罚记录里会留下域名，供审核员判断。
- 能力边界：需要群管理员开启「接收所有消息」；认不出图片和二维码；开始记录进群之前被邀请进群的人，以及机器人离线时进群的人，查不到进群时间；
  统计天数超过处罚记录的保留期时，只能数到还留着的记录。

## ADR-0088：记录成员进出，再次申请时提示曾离开

- 状态：已实现（随 `1.2.0` 发版，未在真实群里验证）
- 背景：用户 2026-12-22 选定。QQ 的 `GROUP_MEMBER_REMOVE` 只有群、成员和时间，没有操作人和原因，自己退群和被移出是同一个事件。
- 决策：
  1. 新表 `group_member_changes` 只存群、成员 ID、种类和时间。种类有 `join`、`leave`、`removed` 三种；
  2. 机器人移出成员时先在内存里记一笔，10 分钟内收到那个人的离群事件就存成 `removed`。
     其余一律是 `leave`，界面写明「QQ 不说明是自己退的还是被移出的」，不猜；
  3. 提示只给审批的人看，不影响自动通过或拒绝；
  4. 报表新增进群、离群次数，不计入「群活跃」。这是对 ADR-0059「不新增埋点」的例外：进出人数没有别的来源；
  5. 同一人同一方向的事件 5 分钟内重复到达只算一次；离群事件不发私信，免得大群刷屏；
  6. 保留期跟随 `auditLogRetentionDays`，接入 `/data` 的导出与匿名化。
- 能力边界：从更新后开始记，机器人离线时的进出补不回来；移出后没等到事件就重启，会记成 `leave`；
  超过保留期后不再提示。

## ADR-0089：每日和每周小结，默认不发，由管理员自己订

- 状态：已实现（随 `1.2.0` 发版，未在真实 QQ 里验证）
- 背景：用户 2026-12-22 选定 TODO 的 N10。管理员想不打开后台也知道还有多少事没处理。本条代替 ADR-0059 的第 7 点（不做定时推送）。
- 决策：
  1. 做成两个通知话题，沿用 `/notify` 的订阅、门槛和退订，不另建一套名单；
  2. **默认没有人订**。门槛被调到平台档时，也不像其它平台话题那样替全局超管自动订上；
  3. 四个数里，待审批和待处理申诉是**现在**的数量，处罚和报名是**统计时段内新增**的。全是 0 就不发；
  4. 订「全部」的合成一张，只订某几个群的每群一张：退订按钮退掉的正好是这张卡对应的那条订阅；
  5. 设定钟点后 3 小时内没发成就跳过，不补发。去重记在投递记录里，重启不会重发；
  6. 日期和钟点按 `displayTimezone` 算，不看服务器时区。
- 影响：不改表结构。投递记录里「全部」的小结显示为「全部群」，不计入报表的按群统计。
- 能力边界：对方关掉了「允许主动发送」时收不到，投递记录里能看到失败原因。报名后又取消的不计入报名数。

## ADR-0090：定时发言的图片存在本地目录，每次发送前重新上传

- 状态：已实现（随 `1.2.0` 发版）
- 背景：用户 2026-12-22 选定「海报、课表可以定时发」。官方发图要先上传换一个有有效期的 `file_info`，再发一条富媒体消息。
- 决策：
  1. 原图存 `data/announcement-images/`，文件名随机生成，任务里只记文件名和大小。
     没有存进数据库：任务是群设置里的一段 JSON，每次触发都要整段重写，塞进几 MB 的图会拖慢所有任务；
  2. 每次发送都重新上传，不存 `file_info`：任务可能隔几周才触发一次，存下来的早就过期了；
  3. 图片单独成一条，先图后文。图片失败（包括文件丢失）时正文照发，私信配置者，不重试；两条合起来算一次触发；
  4. 只在管理后台上传。群里发给机器人的图片不收，机器人不保存成员发的内容；
  5. 按文件头认 png 和 jpg，不信扩展名；最大 5 MB，只有这一个接口放宽请求体上限；
  6. 停机静默的判断在上传之前，静默时连上传都不做。
- 影响：去掉图片、换图、删任务时删旧文件。数据库备份不含图片，换服务器要另外拷目录。

## ADR-0091：私信菜单由超管在后台启用，机器人不自动写

- 状态：已实现（随 `1.2.0` 发版，没有调用过真实接口）
- 背景：用户 2026-12-22 选定 TODO 的 N8。官方 `PUT /v2/menu` 整份覆盖、立刻对所有人生效，用户可能已经在 QQ 开放平台配过菜单。
- 决策：
  1. **启动和升级都不写菜单**，只在平台超管点了「启用」「更新」「停用」时写，每次都审计；
  2. 菜单内容写在代码里（`PRIVATE_MENU`），不做自定义编辑。对所有人一样，所以只放普通成员用得到的指令；
  3. 每次先读 QQ 上的现状再动手，状态以 QQ 为准，不靠本地记的开关；
  4. 别处配的菜单要再确认一次才换，换之前先存好，停用时恢复；启用后又在别处改过的，停用时不动它；
  5. 本地还记着上次写的那份：以后版本改了菜单，能认出旧的是自己的，提示「更新」，不会当成别人的存起来。
- 影响：不加表，存在 `group_settings` 的 `__default__` 行，键 `privateMenu`。
- 能力边界：点菜单只是把文字填进输入框，不能直接发出或弹卡片。官方文档没写怎么清空菜单，目前传空列表，要真机确认；
  也没写要不要申请权限，QQ 返回 11253 时页面会说明没有开通。

## ADR-0092：@全体成员用官方新写法，总开关默认关，每群每天只发一次

- 状态：已实现（随 `1.2.0` 发版，未在真实群里验证）
- 背景：用户 2026-12-22 选定。ADR-0045 试过的 8 种写法都无效；官方文档现在的写法是 `<qqbot-at-everyone />`，
  要求机器人是群管理员，每群每个自然日 1 次。
- 决策：
  1. 总开关 `mentionEveryoneEnabled` 默认关。以前就有活动开着 `mentionAll`（那时只提示手动 @），
     不加总开关的话，更新后这些活动会突然 @ 全群；
  2. 所有 @全体 都走 `EveryoneMentionService`，由它判总开关和次数。次数记在 `group_settings`，按北京时间换日；
  3. 先记「今天用过」再发，重启不会当天发第二次。平台明确拒绝、或被停机静默拦下时退回这一次；没等到响应时不退；
  4. 标签只放在纯文本里，不放进卡片：带按钮的卡片被拒时，会被误判成「这个群不支持按钮」，以后的卡片都没有按钮；
  5. @ 失败时正文照发。没等到响应时不重发，免得群里出现两条；
  6. 活动只在发出了卡片的群里 @，而且操作者要是那个群的群管理员。重发卡片、活动提醒、手动试发都不 @；
  7. 正文里不能手写这个标签，活动标题里的尖括号会去掉，绕不过总开关和次数。
- 能力边界：平台返回成功不等于真的提醒到了人，要用 `/testat all` 真机确认。群主可能还要单独允许机器人 @全体。

## ADR-0093：群管理员和审核员可以登录后台，由服务端按群限制

- 状态：已实现（随 `1.3.0` 发版，未在真实群里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N14。以前只有全局超级管理员能登录后台，群管理员只能用指令。
- 决策：
  1. 至少在一个群里是审核员（120）的人就能用 `/admin login` 拿链接，进去能做什么仍按每个接口原有的门槛；
  2. 限制在服务端。`test/adminApiGroupAdminScope.test.ts` 用真实的监听口，拿只管一个群的管理员把每个登记过的接口都碰一遍别的群；
     新接口没补用例，测试就不通过。网页隐藏菜单只是少走弯路；
  3. 权限每次请求现查。被撤销、到期或开关关掉后，下一次请求就作废会话，不等 12 小时；
  4. 热改项 `adminApiGroupLogin` 默认开。它不会主动处罚或发消息，要开放的也正是这个；不想开放可以关掉；
  5. 核对时补了两处：后台把活动绑到另一个群，要在那个群也是群管理员；往某个群发测试通知卡，要是那个群的审核员。
- 能力边界：机器人里的 `/activity bind` 仍按老规则，只看活动归属群的权限，这次没改。
- 影响：后台暴露给更多人，`ADMIN_API_PUBLIC_BASE_URL` 应当用 HTTPS。

## ADR-0094：规则试一试用线上同一套判断，不留任何痕迹

- 状态：已实现（随 `1.3.0` 发版）
- 背景：用户 2026-12-23 选定 TODO 的 N15。改完规则只能等真人触发才知道对不对。
- 决策：
  1. 消息走 `MessageGuardService.preview`，入群回答走 `JoinApprovalService.preview`，和线上共用判断代码，不另写一套；
  2. 消息每次都新建一个判定器：线上那个会把消息计进刷屏次数，还会查真人的违规次数；
  3. 按普通成员算。新人、第几次违规、星期几的几点由试的人指定；
  4. 输入内容不保存，不写审计和日志。接口用 POST，免得内容出现在网址里；
  5. 结果里有关键词和正则原文，只在后台提供（本群审核员起，和查看规则一致），机器人指令里没有。
- 能力边界：刷屏看的是连续发了多少条，单条试不出来；分享卡片不能试；入群不检查黑名单。页面上都写明了。

## ADR-0095：入群名单只存姓名和班级，对不上只转人工

- 状态：已实现（随 `1.3.0` 发版，未在真实群里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N16。班级库只有班级，核对不了申请人是不是这个班的。名单是个人信息，要限制谁能看，并能设定何时删除。
- 决策：
  1. 每个群一份，存在 `join_lists`，一群一行，重新导入就是整份替换，不会新旧混在一起；
  2. 只存姓名和班级。学号等其他列在浏览器里就去掉，不提交；
  3. 导入、改删除时间、删除都要本群群管理员。导入后没有查看内容的接口，页面上只有总人数、各班人数、导入的人和删除时间；审计和日志只写数量；
  4. 必须定删除时间，1 到 180 天。到期的名单立刻不再使用，统一扫描时从库里删掉；停机静默时也照删；
  5. 名单对不上只转人工，不自动拒绝：改过名、写了简称、名单漏人都会对不上。选了「全部自动通过」时，对不上的也转人工；
  6. 打开了开关但没有名单（没导入或已到期）时，全部转人工，并写明原因；
  7. 重名要靠班级区分；名单里没写班级的只核对姓名。认不出的少见姓名，只有名单里恰好一个名字单独出现在回答里才算认出；
  8. 核对结果显示在审批卡、`/pending`、后台「入群审批」和「试一试」里，本群审核员能看到。发给申请人的理由只说对不上，不说是姓名还是班级。
- 影响：新表 `join_lists`。名单里没有 openid，`/data export` 和 `/data anonymize` 不处理它，要删就在后台删。
- 能力边界：只核对填写的内容，不能证明是本人，知道同学姓名和班级的人能照着填。数据库备份里的旧副本要等备份轮换才会消失。

## ADR-0096：申请超时只提醒一次，合成一张卡片

- 状态：已实现（随 `1.3.0` 发版，未在真实 QQ 里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N17。申请只在收到时通知一次，错过就要自己去翻。
- 决策：
  1. 按群设置 `joinRemindHours`，0 到 168 小时，默认 0（不提醒）；
  2. 发给订阅了本群「入群申请」的人，权限和收件上限沿用通知中心。没人订阅时不算提醒过，等有人订阅后再发；
  3. 每条申请只提醒一次。同一个群一小时最多一张卡片，把超时的合在一起；
  4. 只在展示时区的 8 点到 23 点发，夜里超时的到早上再发；
  5. 发之前先和 QQ 同步一次，别处已经处理掉的不再提醒；
  6. 卡片只有条数和等了多久，加一个「去审批」按钮，不带申请人的回答；
  7. 进度存在 `group_settings`（`joinReminder`），重启后不会重复发。
- 能力边界：没和机器人私聊过、关了主动消息的人收不到。

## ADR-0097：欢迎卡按钮的内容私信给本人

- 状态：已实现（随 `1.3.0` 发版，未在真实 QQ 里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N18。欢迎语只有文字，新成员要自己记指令。
- 决策：
  1. 开关 `welcomeButtons` 默认关，依附在迎新上。群规内容写在 `groupRulesText`，最多 1500 字；
  2. 没写群规时不显示「看群规」，没有开放报名的活动时不显示「看活动」；
  3. 谁都能点，不限新成员。内容先私信给点的人，避免群里刷屏；
  4. 私信发不出去时在群里回一次。「填资料」在群里只说怎么做，不显示这个人的资料；
  5. 同一个人 10 秒内、同一个群的群内回复 60 秒内重复点不再回；
  6. 发带按钮的卡片失败时，欢迎语的文字照常发，不影响迎新。
- 能力边界：机器人没有「自定义按钮」权限时没有按钮。

## ADR-0098：活动开始前私信已报名的人，每个活动单独开

- 状态：已实现（随 `1.3.0` 发版，未在真实 QQ 里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N19。活动原来只有报名截止时间和群里的报名提醒，没有开始时间。
- 决策：
  1. 活动新增「开始时间」和「提前多久提醒」，存在 `activity_settings`，不改表。不设提前量就不发，默认不发；
  2. 只发给已报名的人，不发给候补。结束报名不影响提醒，草稿和已取消的不发；
  3. 到了提醒时间之后才报名的人不再提醒，他刚看过开始时间；
  4. 按人记在 `activity_notifications`（类型 `starting`），**先记再发**：重启后只补没轮到的人，不会重复；代价是发送失败的不重试；
  5. 改了开始时间就按新时间重新算，之前提醒过的人会再收到一次；
  6. 不受 `activityNotifyDailyLimit` 限制，也不占它的额度：漏掉这条会误事。仍按 `activityNotifyRatePerSecond` 排队；
  7. 发送在后台进行，不占住统一扫描。每发一条前再看一次：停机静默、活动取消、本人取消报名都会停下；
  8. 发完私信发起人成功和失败的人数。
- 能力边界：没和机器人私聊过、关了主动消息的人收不到。机器人在提醒时间到活动开始之间一直离线，就不会补发。

## ADR-0099：复制活动只带设置，不带报名和时间

- 状态：已实现（随 `1.3.0` 发版）
- 背景：用户 2026-12-23 选定 TODO 的 N20，每周例会、固定比赛不用重填。
- 决策：
  1. 带走标题、简介、链接、名额、限制、附加问题、绑定群、递补方式和各项开关（含提前多久提醒）；
  2. 不带报名、候补、答案、冻结名额和三个时间（开始、截止、群提醒）：旧时间留着，容易忘了改就发出去；
  3. 副本是草稿，有新短码，发起人是点复制的人；
  4. 等于新建活动，所以要归属群的群管理员。只是原活动的发布者、已经不是群管理员的，不能复制。

## ADR-0100：收集表只在私信里填，只有群管理员能看内容

- 状态：已实现（随 `1.3.0` 发版，未在真实 QQ 里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N21：不办活动也能收集信息并导出。这会多收集个人信息。
- 决策：
  1. 题目写法和一问一答的填写流程与报名附加问题（ADR-0086）共用一套代码；
  2. 只有本群群管理员和平台超管能看内容、导出，审核员不能。机器人里只显示份数，内容只在后台看；
  3. 每人一份，截止前可以重填；停止后只能撤回，不能再改；
  4. 题目里出现身份证、银行卡、密码、验证码这类字样时不让建；
  5. 新建后不自动发群，由群管理员点「发到群里」；
  6. 导出默认不带填写人，填空题只写「已填」；完整导出要另选。两种都写审计，在后台看内容不写审计；
  7. 停止或截止后按 `auditLogRetentionDays` 连同内容一起删除，也可以随时手动删。
- 影响：新增 `collect_forms`、`collect_form_submissions` 两张表，启动时自动建。填写内容接入 `/data` 与保留期清理。
- 能力边界：QQ 不给机器人成员名单，所以核对不了填写人是不是本群成员，拿到编号的人都能填。敏感题目按字样拦，换个说法拦不住。

## ADR-0101：举报箱默认关，审核员看不到提交人

- 状态：已实现（随 `1.3.0` 发版，未在真实 QQ 里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N22：成员私信提交，审核员处理。举报人身份不能外泄，也不能因为一条举报就处罚人。
- 决策：
  1. 每个群默认关闭，由群管理员打开；机器人不会自己在群里宣布；
  2. 只收私信。在群里发 `/举报` 只提示去私信，不显示写了什么；
  3. 审核员能看内容、能处理，但看不到提交人；群管理员和平台超管能看到，便于追问和处理恶意举报；
  4. 被举报的人看不到针对自己的那条，也收不到提醒、处理不了。按绑定的 QQ 号认人；
  5. 只记录「已处理」或「不处理」，**不自动处罚**，要处罚另外操作。处理后只告诉提交人已经处理完，不说结果；
  6. 提醒走 `/notify` 的「处罚与申诉」，卡片里不放内容，点开才看；
  7. 每人 24 小时最多 5 条，撤回的也算，避免刷屏；
  8. 没认出是哪个群时让本人写群号，不列出机器人在哪些群；
  9. 提交不写审计：审计谁都能查，写了就等于公开提交人。打开、关闭和处理写审计；
  10. 处理过的按 `auditLogRetentionDays` 清理，待处理的不自动删。
- 影响：新增 `feedback_tickets` 一张表，启动时自动建。开关存在 `group_settings`，键 `feedbackEnabled`。
- 能力边界：被举报的 QQ 号是提交人自己填的，机器人没有核实。被举报的人没绑定过 QQ 号时认不出来，他如果是审核员就能看到。
  群里唯一有权限的人被举报时，只有平台超管能看到；平台超管也只有这一个人时，就没人能看到。

## ADR-0102：规则改动另存一张表，改回时不盖掉后来的改动

- 状态：已实现（随 `1.3.0` 发版）
- 背景：用户 2026-12-23 选定 TODO 的 N23。审计只有一段文字，还原不了；「恢复默认」以前也没有回头路。
- 决策：
  1. 在 `GroupConfigStore` 里统一记，指令、卡片、后台三个入口都经过它，不会漏。一次改多项算一条；
  2. 每个字段记改动前后的值，以及是单独设置的还是继承来的（ADR-0072）。改回继承时就恢复成继承，不把当时的全局值写死；
  3. 后来又改过的字段不动，列出来告诉操作者。关键词、白名单这类名单例外：只撤掉这一次加的、补回这一次删的；
  4. 改回也是一次改动，会再记一条，所以可以再改回来；
  5. 记录里有关键词和正则原文，只在后台给能改规则的人看（本群群管理员起）。审计只写改回了哪几项，不写值；
  6. 每个群留最近 100 条，并按 `auditLogRetentionDays` 清理。
- 影响：新表 `rule_changes`。直接改库、`/migrate` 的改写不经过这里，不会有记录。
- 注意：操作者 ID 和审计一样保留，`/data anonymize` 不改。

## ADR-0103：黑名单和群里的权限可以设到期，判断时现看时间

- 状态：已实现（随 `1.3.0` 发版，未在真实群里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N24，例如拉黑 30 天、临时审核员。
- 决策：
  1. `blacklist_entries` 和 `permission_grants` 各加一列 `expires_at`，空就是永久，旧数据不变；
  2. 有没有效在判断那一刻看时间，不等定时任务。任务晚跑或机器人重启，都不会让过期的继续生效；
  3. 定时任务只做善后：删掉过期记录、写审计，黑名单还要解除 QQ 那边的群拉黑，失败最多试 3 次，仍失败就在审计里写明；
  4. 全局超级管理员不能设到期，否则最后一个到期后没人能管；
  5. 期限按天，1–3650。指令里天数后面不认识的词直接拒绝，不当成永久处理；
  6. 规则自动拉黑和处罚卡上的「拉黑」仍是永久，要限期就在后台处理。
- 能力边界：到期只解除限制，不会把人拉回群。`scanIntervalMs` 为 0 时没有定时任务，QQ 那边的群拉黑不会自动解除。

## ADR-0104：审核员处理统计按人列数，不排名

- 状态：已实现（随 `1.3.0` 发版）
- 背景：用户 2026-12-23 选定 TODO 的 N25，想知道每人处理了多少、平均多久。
- 决策：
  1. 只用已有记录（入群申请、申诉、处罚处置），不新增采集，放在「报表」页，门槛和报表一样是本群群管理员；
  2. 按处理的时间归到某一天，不按收到的时间，否则昨晚收到、今早处理的会算丢；
  3. 用时从机器人收到算到处理完，不扣夜里和没人在线的时间；
  4. 机器人按规则和黑名单处理的单独列，不和人混在一起；过期的申请没人处理过，不算；
  5. 通过申诉会同时解除处罚，「申诉」和「处罚处置」各记一次；
  6. 按名字排序，不做排名：次数多少受值班时间影响，不说明谁做得好。脱敏的 CSV 里不出现 QQ号。
- 能力边界：直接在 QQ 里处理的不知道是谁，不计入；机器人离线后补收的申请从补收时算起，用时会偏短。

## ADR-0105：按时段换规则只改「现在用哪套值」，不改写保存的规则

- 状态：已实现（随 `1.3.0` 发版，未在真实群里验证）
- 背景：用户 2026-12-23 选定 TODO 的 N26，例如夜里防刷屏更严。
- 决策：
  1. 时段存在规则字段 `schedules` 里，判断消息和申请时用 `getAt(群, 时刻)` 现算。不用定时任务到点改规则，停机或崩溃不会卡在夜间那一套；
  2. 一条消息只取一次配置，从判断到处罚通知都用同一套；时区用 `displayTimezone`；
  3. 时段不能重叠，最多 6 个。可以跨零点，星期按开始那天算；开始和结束相同是 24 小时；
  4. 只能换开关、数值和处理方式，不能换关键词、名单和文案；
  5. 群里没设时段就跟随全局的时段，但群里单独设置过的项不受全局时段影响，和平时「单群优先于全局」一致；
  6. 时段里写了入群处理方式时，不看旧的「自动通过」开关，否则「夜里全部人工」会变成全部自动通过；
  7. 在后台设置，指令里只能用 `clear` 清空；规则卡和后台都写明现在用的是哪一套。
- 能力边界：没找到设置全员禁言的官方接口，做不到。
- 影响：`/status` 等只读展示仍显示平时的规则。

## ADR-0106：活动分享链接只带短码，二维码在网页里画

- 状态：已实现（随 `1.3.0` 发版，没有调用过真实接口）
- 背景：用户 2026-12-23 选定 TODO 的 N27。官方 `POST /v2/generate_url_link` 生成加机器人为好友的链接，
  附带的 `callback_data`（最多 32 字符）会在 `FRIEND_ADD` 事件的 `scene_param` 里带回来。
- 决策：
  1. 附带内容是 `activity-<短码>`。它写在网址里谁都能改，只用来找活动，报名照常查资料和限制；
  2. 从链接加好友的人收到活动卡；草稿只说还没开放，不透露标题；已结束、已取消的说明状态；
  3. 这类加好友不再给超管发「好友变动」，否则海报贴出去会刷屏。找不到活动的照旧通知；
  4. 事件名 `FRIEND_ADD`、`C2C_FRIEND_ADD` 都认；
  5. 二维码由管理后台网页用 `uqr` 画，不给机器人加运行依赖，也不把链接交给第三方网站；
  6. 链接每次现要，不存库：官方文档没写有效期。
- 能力边界：官方文档没写已经是好友的人再打开会怎样，多半没有事件。所以图片和页面上都写了 `/activity #短码` 作为后备。
  不在群里的人也能扫码报名，要限制得用学院、年级。

## ADR-0107：后台动画只用浏览器自带能力，加载优化不改接口

- 状态：已实现（随 `1.3.0` 发版，只用模拟数据看过，没在 QQ 内置浏览器试）
- 背景：用户 2026-12-23 要求「打磨UI界面，现代化，动画效果、性能优化都做」。在现有两种外观上打磨，不换设计。
- 决策：
  1. 不引动画库：用 CSS、`TransitionGroup` 和 `<dialog>`，浏览器不支持时没有动画，不影响使用；
  2. 只动位移、缩放和透明度，时长不超过约 0.3 秒（图表、进度条和工作台数字约 0.5 秒）。`prefers-reduced-motion` 全部关闭，脚本动画先问 `motionAllowed()`；
  3. 弹窗关闭时淡出的是一份画面副本，真正的弹窗立刻关掉。页面常在关闭时清空数据，直接给弹窗加离场动画会看到内容先变空；
  4. `api/client.ts` 合并同一时刻的相同读请求；一有写操作就清空，写完再读一定重新请求；
  5. `index.html` 预先请求 `/auth/me`，地址和请求方式要与 `stores/session.ts` 一致，否则会白发一次；
  6. `web/vite.config.ts` 把框架和共用小件各合成一个文件。`styles.css` 必须最先引入，组件自己的样式才能盖过它。
  7. 配色分「素色」（默认）和「鲜艳」，写在 `<html data-color>` 上。用户先觉得「有点太鲜艳了」，看过对比图后要求能自由切换。
     素色用中性灰底、低饱和度的蓝，颜色只用在主要按钮、选中项和状态上，文字和底色的对比度都不低于 4.5。
     鲜艳只在 `styles.css` 里覆盖颜色变量；新增颜色变量时两套都要定。
  8. 换外观、配色、明暗时直接换，不做淡入淡出。1.3.0 用 `document.startViewTransition` 整页淡入淡出，
     加上每个元素自己的颜色过渡，切换时每帧都要重算和重画整页，用户反馈「很卡」。现在切换那一下关掉所有过渡（`lib/theme.ts`）。
- 没做：静态文件改用 brotli。实测比 gzip 只再小约一成，且文件有长缓存，不值得多一套压缩。

## ADR-0108：入口按「要做什么」排，常用操作不换页

- 状态：已实现（随 `1.4.0` 发版；后台用真实后台程序加测试数据走过，机器人菜单没在真机点过）
- 背景：用户 2026-12-23 要求「梳理平台逻辑，优化操作线路和操作体验」。逐页走下来的问题：审核员有权看处罚和黑名单，机器人菜单里却点不到；
  「投递记录」审核员能用却没有入口；点进一个人再返回，筛选和页码全没了；拉黑一个人要换页重新选群；定时发言要会写 cron。
- 决策：
  1. 后台侧栏分成「待处理、成员、群运营、记录、平台」，入口显示的条件和服务端门槛一致。手机底部只放「待处理」；
  2. 快速跳转（`QuickJump`）找页面和人，只在浏览器里匹配菜单名和别的叫法，不加接口。加新页面时在 `App.vue` 的 `words` 写上人们会用的叫法；
  3. 筛选和页码由 `useQuerySync` 写进地址，用 `replace`，不增加后退步数。`group` 没写时沿用上次选的群。新列表页都要接上；
  4. 定时发言仍存 5 段 cron，界面只认每天、每周、每月三种，认不出来的原样交给「自己写」，不改动；
  5. 新建活动分两步请求：先建草稿，再逐项存时间和名额。某一项失败只说明那一项，不回滚，免得重复建；
  6. 机器人管理菜单放在一张卡上，按卡片标准「一层放得下就不拆两层」。`/menu review`、`/menu ops` 和它们的门槛不变；
  7. 「登录后台」按钮只在私信里出现，登录链接是凭据。
- 影响：只改入口和界面，指令、接口、权限和数据库都不变。

## ADR-0109：事件按人排队同时处理，回复不等通知

- 状态：已实现（随 `1.5.0` 发版；只用模拟的 QQ 接口测过，没在真实群里试）
- 背景：用户 2026-12-24 要求「进行整体代码审查，性能优化等」。QQ 接口一次约 1 秒（线上日志），
  而回调事件全局逐条处理、所有出站消息也逐条发：一个人点按钮，别的群撤回违规消息都得等；群发 50 条通知时，回复要等近一分钟。
- 决策：
  1. 回调事件按人排队（`KeyedQueue`）：同一个人的按接收顺序，不同人的同时处理，最多 8 个。
     同一个人先发「/xx」再点按钮，顺序不能乱，所以按人而不是按群；
  2. 发消息分队：回复按群或人各一队；主动消息共用一队逐条发，QQ 对它的限额更紧，频率不能因此变高。
     任意两条的开始时间仍至少隔 400 毫秒，同时等回应的最多 5 条；
  3. 重复推送的事件在入口挡掉，记最近 2000 条，只在内存里，重启后不记得。
     @ 机器人的那条和同一条的普通推送分开记，否则可能把指令丢了；入群申请不挡，重推时要补发没发出去的通知；
  4. 保存正则时用 `node:vm` 限时 500 毫秒试跑，超时就拒绝。正则在主线程上跑，一条卡住所有群都没有响应。
     试的是重复的字符和正则里出现过的词，能认出常见的危险写法，不保证认出全部；以前存好的不会自动检查；
  5. 后台只信本机和内网反代报来的来访 IP。反代在公网另一台机器上时，看到的会是反代自己的 IP，登录限流会合在一起算。
- 没做：缓存 SQLite 预编译语句。实测每次读写约 10 微秒，缓存没有可见的差别。

## ADR-0110：加好友、进群只能事后引导，不做审批

- 状态：已实现（随 `1.5.0` 发版；没在真机试过）
- 背景：原计划做好友申请和群邀请的审批（TODO A2）。2026-12-24 查官方接口索引（内容截至 12-15），52 个接口、26 个事件里没有这两种审批，
  `FRIEND_ADD`、`GROUP_ADD_ROBOT` 到的时候已经加上了。
- 决策：
  1. 加好友的人收到一张私信：先绑定 QQ 号，再看菜单。从活动链接来的只发活动卡，不发这张；
  2. 把机器人拉进群的人收到一张私信：设管理员、开「接收所有消息」、绑定群号、设规则。群里不发（ADR-0074）；
  3. 会主动发私信，所以由热配置 `newcomerGuideEnabled` 控制，默认关；静默期间不发；
  4. 超管照旧收到「好友变动」「机器人入群」通知。
- 能力边界：对方关了主动消息就收不到。拉机器人进群的人没和机器人说过话时能不能收到，要真机确认。

## ADR-0111：停机后被守护进程拉起时保持静默

- 状态：已实现（随 `1.5.0` 发版）
- 背景：线上由 systemd 托管（`Restart=always`），`/stop` 停机约 5 秒后又被拉起来，照常说话，等于没停住。
- 决策：
  1. 停机时本来就写了留痕。启动时离停机不到 60 秒，就当是被守护进程拉起的，转成永久静默，私信停机的人，等 `/start`；
  2. 超过 60 秒的当作人启动的，照旧清掉留痕、正常服务；
  3. 不用单独的退出码加 `RestartPreventExitStatus`：要改每台服务器的服务文件，而且停下后只能登服务器恢复。
- 顺带修复：永久静默存成 `until: null`，读回来却被当成已到点，重启后就失效了。
- 影响：60 秒内手动启动也会是静默，发 `/start` 即可。

## ADR-0112：出错时先保数据，停机逐步走完

- 状态：已实现（随 `1.6.0` 发版）
- 背景：用户 2026-12-24 要求「增强代码健壮性和可维护性」。审查发现停机的任一步抛错都会跳过后面的落库，
  日志文件写失败、漏接的 Promise 错误会让进程直接退出，数据库写失败只有打开 `/status proc` 才看得到。
- 决策：
  1. 停机每一步各自兜错、各自限时，出错只记日志；重复触发只停一次。各步上限加起来不到 60 秒，因为重启助手只等旧进程这么久；
  2. 单实例锁在关库之后才放开。早放的话，新进程可能读到还没写完的数据；
  3. 漏接的 Promise 错误记日志继续跑；没接住的同步异常先落库（最多 5 秒）再以退出码 1 退出，由守护进程拉起，因为内存状态可能已经乱了；
  4. 数据库写失败私信「启动报告」的订阅者，最多 6 小时一次，静默期间不发；
  5. 规则改动记录和群投票里读不出来的行跳过并记日志。入群名单不这样做：少一行就可能放错人，所以仍然整个停用；
  6. 测试代码纳入类型检查（`tsconfig.test.json`）。之前没查过，有的测试把配置传错了位置，断言照样能过。
- 没做：写失败自动重试。单条写入重放可能和后来的写入顺序颠倒，把新值盖成旧值。

## ADR-0113：字体下载按线路清单挑镜像

- 状态：已实现（随 `1.7.0` 发版；在服务器上自动挑线路下载成功，单独试时只有 gh-proxy.com 能下完）
- 背景：用户 2026-12-25 要求各项目的下载分成「来源」和「镜像」两项，默认自动挑最快的，镜像清单在个人官网统一维护，程序内置同样的一份。
  机器人只有统计图的中文字体会联网下载，来源只有 GitHub。自动更新由 GitHub Actions 推包到服务器，不下载，不适用。
- 决策：
  1. 只有一个来源，所以只加「镜像」一项（`downloadMirror`）：`auto`、`direct` 或镜像代号。选定的镜像用不了就报错，不悄悄换；
  2. 清单只决定从哪下。字体的大小和 SHA-256 写在程序里，不管走哪条线路都要对得上；
  3. 默认字体地址改成钉住版本的原始文件地址，内容和以前一样。存着旧默认地址的仍按默认处理，填了别的地址就只从那里下；
  4. 出图最多等 10 秒，到点先发文字统计，字体在后台接着下，免得卡住这个人后面的操作；
  5. 选线路的写法与其他项目共用一份例子（`test/fixtures/download-lines-cases.json`），改动时要一起对。
- 没做：不保存测速结果，也不记哪条线路要歇一会儿。字体下成功后不会再下，失败后本来就要重测。

## ADR-0114：机器人自己从 Release 下载安装包

- 状态：已实现（随 `1.8.0` 发版；没在服务器上实际下载过）
- 背景：用户 2026-12-26 希望服务器直接去拉取安装包。ADR-0081 的 SSH 上传要在 GitHub 存服务器地址和私钥，还要给不固定的来源 IP 开着 SSH 端口。
- 决策：
  1. 发布工作流把安装包附到 Release，和 SSH 上传的是同一份文件。只有这个任务有 `contents: write`，并且同样经过 `production` 环境的放行；
  2. 机器人只负责把包和投递标记放进 `incoming/`。校验、提醒、宽限期、替换、回滚沿用 ADR-0065；
  3. 版本号、大小和 SHA-256 只从 GitHub 官方接口直连取，镜像只用来传文件（ADR-0113）。接口连不上就等下一轮，不改从镜像取；
  4. 只认比正在运行的新的正式版本。处理过的安装包按 SHA-256 记在 `data/release-pull.json`，取消或回滚后不会又拉回来；
  5. `pullReleases` 默认关。自己改过代码的部署如果默认打开，会被本项目的新版本覆盖；
  6. SSH 上传保留。仓库变量 `SSH_UPLOAD` 设成 `off` 后只在手动触发时用。
- 实测（2026-12-26，线上服务器）：GitHub 接口能连上。直连 GitHub 下载 16 MB 的字体失败，经 gh-proxy.com 能下完，约 0.28 MB/秒。安装包本身还没试过。
- 后续（2026-12-26，`1.8.0` 上线后）：在服务器的临时目录里下载 `deploy-1.8.0.tgz` 成功，用时约 15 秒，SHA-256 一致。`pullReleases` 还没有在线上打开，完整走一遍见 TODO §4.7。
- 影响：第一个带这个功能的版本仍要经 SSH 上传。安装包仍不含依赖。

## ADR-0115：同一条处罚排队处理，改写数据前后先等写库

- 状态：已实现（随 `1.9.0` 发版）
- 背景：ADR-0109 起不同的人的事件会同时处理，等官方接口期间手里的旧记录可能已经过时。另外 `/data` 直接改数据库，内存里的处罚、申诉没有重新载入，下一次保存会把原文写回去。
- 决策：
  1. 处罚的解除、改禁言、移出、拉黑按处罚编号排队，轮到时重新读当前记录。不同的处罚互不等待；
  2. 直接改数据库的操作（`/data` 匿名化、`/migrate`）改写前后都先等写队列清空，再重新载入内存。以后新增内存里的个人数据，要同时加进这里的重新载入；
  3. 有仓储的服务都用同一个写队列，写库失败才会被统计和提醒（ADR-0112）；
  4. 整表载入时，重复的 ID 和状态文字只留一份。审计的理由大多不重复，不做。
- 实测（2027-01-01，模拟数据，15 万条审计、5 万条申请、1 万人）：载入后的堆内存从约 220 MB 降到约 176 MB。载入时间多出约一成，仍是 2 秒多。
- 没做的：申诉「全部」、身份列表和举报箱仍一次返回全部，要改就得接口和页面一起加分页。

## ADR-0116：群里的按钮填入指令，由本人发送

- 状态：已实现（随 `1.10.0` 发版；没在真实 QQ 里试过）
- 背景：用户 2027-01-01 要求「尽量减少那种点击按钮直接弹窗的做法，而是给出对应的指令信息手动发布，特别是在群里，要不然都看不出是谁发起的」。
  回调按钮点了以后，群里只看到机器人发出一张新卡。
- 决策：
  1. 发到群里的卡片，凡是有等价指令的按钮都改成指令按钮，只填进输入框（`enter: false`），不弹窗；
  2. 私信里只有自己，所以只替换原来带确认弹窗的按钮，按发送就是确认；
  3. 在 `RichMessageSender` 发送前统一替换。等价指令由各模块在回调定义的 `manualCommand` 里给出，卡片代码不用改；
  4. 成员在群里点的按钮（报名、取消报名、活动详情、订阅、投票、填表、申诉、欢迎卡）保持回调，报名的确认弹窗也保留。
     成员在群里发的指令不会被响应（ADR-0074），改成填入就用不了。
     私信里的报名和取消报名也不换：指令要先绑定 QQ 号，按钮不用；
  5. 开关类指令写明改成什么值（`/rules set blockLinks on`），多选类写出改完后的整份名单，不写「切换」；
  6. 删关键词用序号，词不出现在群里。
- 代价：管理员在群里连续改几个开关时，每次都要发一条指令。成员点管理员卡片上的按钮，发出去也没有回应，以前会收到「权限不足」。
- 能力边界：看词表、看正则、通知门槛恢复默认等没有等价指令，在群里仍是回调，回复会 @ 点的人。已经发出去的旧卡片不受影响。
