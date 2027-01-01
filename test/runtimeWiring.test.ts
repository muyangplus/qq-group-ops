import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { createDeployment } from "../src/app/boot/deployment.js";
import { createPeriodicTasks } from "../src/app/boot/periodicTasks.js";
import { FakeQueryable } from "./helpers/fakeQueryable.js";
import { createPersistentRuntime } from "./helpers/persistenceRuntime.js";

/**
 * 装配完整性（回归）：`/data` 与管理 API 依赖的仓储必须真的接上。
 *
 * 背景：0.23.0 的生产装配（`main.ts`）是**逐个列举**仓储键的，漏了 `privacy` 与 `adminTokens`，
 * 于是真机上 `/data delete` 报「功能未装配」、`ADMIN_API_ENABLED=true` 也起不来监听口
 * （日志还把它误导成「没有数据库」）。测试替身漏得更多（7 个）。现在装配只发生在
 * `createRepositories()` 一处，这个用例把「整份透传 → 两个功能都可用」钉住。
 */
describe("runtime 仓储装配完整性", () => {
  it("测试替身覆盖全部仓储：/data 已装配", () => {
    const runtime = createPersistentRuntime(new FakeQueryable());

    // 以前这里 configured === false（`repositories.privacy` 没传）
    expect(runtime.privacy.configured).toBe(true);
  });

  it("开着管理 API 时，整份透传能让监听口拿到令牌仓储", () => {
    const previous = {
      ADMIN_API_ENABLED: process.env["ADMIN_API_ENABLED"],
      ADMIN_API_SESSION_SECRET: process.env["ADMIN_API_SESSION_SECRET"],
    };
    process.env["ADMIN_API_ENABLED"] = "true";
    process.env["ADMIN_API_SESSION_SECRET"] =
      "wiring-test-session-secret-abcdefghijklmnop";
    try {
      const runtime = createPersistentRuntime(new FakeQueryable());

      // 以前这里是 undefined → main.ts 跳过监听口（真机上就是这么发生的）
      expect(runtime.adminApiHost).toBeDefined();
      expect(runtime.adminApiHost?.tokens).toBeDefined();
      // 写端点背后的领域服务也装上了
      expect(typeof runtime.adminApiHost?.backend.approveJoin).toBe("function");
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  /** 0.30.2 漏接了这三项，真机上只会回「没装配」；其余服务漏传由 runtime.ts 的类型检查拦住。 */
  it("指令层接上定时发言、活动统计图和名单导出", () => {
    const { context } = createPersistentRuntime(new FakeQueryable()).commandService;

    expect(context.scheduledAnnouncements).toBeDefined();
    expect(context.helpers.statsService()?.canSend).toBe(true);
    expect(context.helpers.exportService()).toBeDefined();
  });

  it("真实装配下 /announce 能建能查", async () => {
    const { commandService, identityMap } = createPersistentRuntime(new FakeQueryable());
    identityMap.bindUser("root", "10001");
    identityMap.bindGroup("g1", "654321");

    const added = await commandService.handle(
      "g1",
      "root",
      "/announce add 0 9 * * * 早上好",
    );
    const listed = await commandService.handle("g1", "root", "/announce");

    expect(added).toMatchObject({ ok: true });
    expect(listed.text).toContain("早上好");
  });

  it("真实装配下 @全体 的总开关默认关，打开后 /announce 与活动都接得上", async () => {
    const { commandService, platform } = createPersistentRuntime(new FakeQueryable());
    const { everyoneMention } = commandService.context;

    expect(await everyoneMention?.send("g1", "大家好")).toMatchObject({ status: "skipped" });
    await platform.set("mentionEveryoneEnabled", "on");
    expect(await everyoneMention?.send("g1", "大家好")).toMatchObject({ status: "sent" });
  });

  it("真实装配下后台开放报名：选了才往绑定群发送卡片，结果写明每个群", async () => {
    vi.stubEnv("ADMIN_API_ENABLED", "true");
    vi.stubEnv("ADMIN_API_SESSION_SECRET", "wiring-test-session-secret-abcdefghijklmnop");
    try {
      const runtime = createPersistentRuntime(new FakeQueryable());
      const { activity, helpers } = runtime.commandService.context;
      const backend = runtime.adminApiHost!.backend;
      runtime.identityMap.bindGroup("g1", "654321");
      const sent: string[] = [];
      vi.spyOn(helpers.cardSender()!, "sendToGroup").mockImplementation(
        (async (groupId: string) => {
          sent.push(groupId);
          return groupId === "g2"
            ? { ok: false, mode: "text", detail: "处于禁言" }
            : { ok: true, mode: "text" };
        }) as never,
      );
      const create = (title: string) => {
        const created = activity!.createActivity({ groupId: "g1", title, createdBy: "root" });
        activity!.bindGroup(created.activityId, "g2");
        return created.code;
      };

      const quiet = await backend.setActivityStatus(create("甲"), "open", "root", {
        sendCards: false,
      });
      expect(quiet).toMatchObject({ status: "open" });
      expect(quiet.delivery).toBeUndefined();
      expect(sent).toEqual([]);

      const loud = await backend.setActivityStatus(create("乙"), "open", "root", {
        sendCards: true,
      });
      expect(sent.sort()).toEqual(["g1", "g2"]);
      expect(loud.delivery?.sent.map((group) => group.officialId)).toEqual(["g1"]);
      expect(loud.delivery?.failed.map((group) => group.officialId)).toEqual(["g2"]);
      expect(loud.message).toContain("已发送到：654321");
      expect(loud.message).toContain("发送失败");

      // 取消：选了才私信已报名 + 候补的人
      const { activityNotifications } = runtime.commandService.context;
      const notify = vi.spyOn(activityNotifications!, "notifyParticipants");
      const withPeople = (title: string) => {
        const code = create(title);
        const { activityId } = activity!.findByCode(code)!;
        activity!.updateActivity(activityId, { capacity: 1 });
        activity!.openActivity(activityId);
        for (const userId of ["u1", "u2"]) {
          activity!.joinActivity({ activityId, userId });
        }
        return code;
      };
      const silent = await backend.setActivityStatus(withPeople("丙"), "cancel", "root", {});
      expect(silent.message).toContain("未通知");
      expect(notify).not.toHaveBeenCalled();
      const told = await backend.setActivityStatus(withPeople("丁"), "cancel", "root", {
        notify: true,
      });
      expect(told).toMatchObject({ status: "cancelled" });
      expect(told.message).toContain("2 名");
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "cancelled", userIds: ["u1", "u2"] }),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("真实装配下群投票能发起、点击按钮能计票", async () => {
    const runtime = createPersistentRuntime(new FakeQueryable());
    runtime.identityMap.bindUser("root", "10001");
    runtime.identityMap.bindGroup("g1", "654321");

    await runtime.commandService.handle("g1", "root", "/vote new 题目 | 甲 | 乙");
    const poll = runtime.polls.list("g1")[0]!;
    await runtime.router.handle({
      type: "interaction",
      interactionId: "i1",
      interactionType: 11,
      groupId: "g1",
      userId: "u1",
      buttonData: `cb:poll:vote:${poll.code}:1`,
    });

    expect(runtime.polls.tally(poll).counts).toEqual([0, 1]);
  });

  it("定时备份挂在统一调度器上，只对 SQLite 开，关闭立即生效", async () => {
    const runtime = createPersistentRuntime(new FakeQueryable());
    const deployment = createDeployment(() => runtime, undefined);
    const enabled = (target: Parameters<typeof createPeriodicTasks>[2]) =>
      createPeriodicTasks(runtime, deployment, target)
        .snapshot()
        .tasks.find((task) => task.name === "db-backup")?.enabled;

    expect(enabled({ driver: "sqlite", path: "data/x.db" })).toBe(true);
    expect(enabled({ driver: "postgres", url: "postgres://db/x" })).toBe(false);

    await runtime.platform.set("dbBackupIntervalHours", "0");
    expect(enabled({ driver: "sqlite", path: "data/x.db" })).toBe(false);
  });

  it("小结挂在统一调度器上，用到的模块降级时不跑", () => {
    const runtime = createPersistentRuntime(new FakeQueryable());
    const deployment = createDeployment(() => runtime, undefined);
    const enabled = (): boolean | undefined =>
      createPeriodicTasks(runtime, deployment, { driver: "sqlite", path: "data/x.db" })
        .snapshot()
        .tasks.find((task) => task.name === "digest")?.enabled;

    expect(enabled()).toBe(true);
    vi.spyOn(runtime.health, "isAvailable").mockImplementation((key) => key !== "join");
    expect(enabled()).toBe(false);
  });

  it("假模式退出前必须先关管理 API 监听口，再关数据库", () => {
    // 背景：假模式（没有 QQ 凭据）在 main.ts 里 `return` 之前会 flush + close 数据库。
    // 管理 API 监听口是在那之前起的 —— 如果先关库、后关（或漏关）监听口，
    // 监听口会把事件循环留住，进程不退出，然后所有读库的接口都 500 `database is not open`。
    const source = readFileSync(
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "utf8",
    );
    const fakeBlock = source.slice(
      source.indexOf('if (runtime.mode === "fake")'),
      source.indexOf("createPeriodicTasks(runtime"),
    );

    expect(fakeBlock).toContain("adminApiHost?.close()");
    expect(fakeBlock.indexOf("adminApiHost?.close()")).toBeLessThan(
      fakeBlock.indexOf("persistence?.close()"),
    );
  });

  it("启动类私信在后台发，不推迟接收事件；假模式退出前也会等它发完", () => {
    // 背景：自动更新后的首次启动先等「已更新」私信发完，线上多花了约 1.2 秒。
    const source = readFileSync(
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "utf8",
    );
    const start = source.indexOf('runInBackground("startup-notices"');
    const block = source.slice(start, source.indexOf("\n  });\n", start));
    for (const name of [
      "announceStartupReport",
      "announceRollbackIfAny",
      "announceRestartIfAny",
    ]) {
      expect(block).toContain(`await ${name}(`);
      expect(source.split(`await ${name}(`)).toHaveLength(2);
    }
    const fakeBlock = source.slice(
      source.indexOf('if (runtime.mode === "fake")'),
      source.indexOf("createPeriodicTasks(runtime"),
    );
    expect(fakeBlock).toContain("await drainBackgroundTasks()");
  });

  it("启动时接事件不排在首轮周期任务后面；停机处理先于两者装好", () => {
    // 背景：首轮入群对账要等 QQ 接口（线上约 0.7 秒），排在前面时这段时间的回调全部落空。
    const source = readFileSync(
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "utf8",
    );
    const parallel = source.slice(source.indexOf("await Promise.all(["));
    expect(parallel).toContain("startGateway(runtime, gateway)");
    expect(parallel).toContain("tasks.runOnce()");
    expect(source).not.toContain("await tasks.runOnce()");
    expect(source.indexOf('process.once("SIGTERM"')).toBeLessThan(
      source.indexOf("startGateway(runtime, gateway)"),
    );
    const shutdown = source.slice(
      source.indexOf("const shutdown = createShutdown("),
      source.indexOf("restartFlow = createRestartFlow("),
    );
    const order = [
      "gateway.stop()",
      "tasks.idle()",
      "drainBackgroundTasks()",
      "runtime.flush()",
      "persistence?.close()",
      "releaseInstanceLock()",
    ].map((step) => shutdown.indexOf(step));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  /**
   * 包模式与逐文件模式合流（ADR-0065 后续修正）：安装器也走「先提醒 → 等宽限期 → 应用」，
   * 两条来源合成一个控制面（`/deploy cancel`、`/deploy now`、卡片按钮、后台「状态」页都只认它）。
   *
   * 背景：包模式原来是「到了就应用」，真机反馈「部署完了、没有重启提醒、机器人自己重启了」。
   */
  it("部署包安装器带宽限期 + 两条来源合成一个控制面（先提醒再应用）", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "utf8",
    );

    const deployment = readFileSync(
      fileURLToPath(new URL("../src/app/boot/deployment.ts", import.meta.url)),
      "utf8",
    );

    // 安装器的宽限期 / 开关 / 当前版本都要**现取现用**（`/config` 改完立即生效）
    expect(source).toContain("combineDeployControls([deployInstaller, deployWatcher])");
    expect(deployment).toContain(
      'graceMs: () => runtime().platform.get("deployRestartDelayMinutes") * 60_000',
    );
    expect(deployment).toContain(
      'autoApply: () => runtime().platform.get("autoRestartOnDeploy")',
    );
    // 「发现新版本」卡上的两个按钮必须与逐文件模式共用同一对回调
    expect(deployment).toContain('encodeCallback("deploy", "cancel")');
    expect(deployment).toContain('encodeCallback("deploy", "now")');
  });

  it("重启流程的接线：排好助手后回写部署监测 + 单飞闸（重复重启回归）", () => {    // 背景：真机报「一次部署改版两次」「手动重启后又自己重启一次」（0.25.0 的 P0 BUG，
    // 见 CHANGELOG 与 ADR-0061）。手动 /restart 与部署自动重启都走 runRestartFlow：
    // ① 排好 respawn 助手后必须回写 `markScheduled`，否则旧进程退出窗口里部署监测会再排一轮；
    // ② 同一时刻只允许一条流程，免得撞车拉起两个 `scripts/respawn.mjs`、写两条重启回执。
    const source = readFileSync(
      fileURLToPath(new URL("../src/app/boot/restartFlow.ts", import.meta.url)),
      "utf8",
    );
    expect(source).toContain("deployWatcher.markScheduled(targetVersion)");
    expect(source).toContain(
      "restart request ignored: another restart flow is running",
    );
  });

  /**
   * 单实例闸接线（ADR-0064）：真机上曾经**两份 `node dist/main.js` 同时跑**，
   * 一次部署各发一张「发现新版本」、各自重启一次（`ps` 里两个 pid 的父进程都是 1）。
   * 这条守卫钉住三件事：抢锁在**接数据库之前**、退出时放开、拒绝启动时留证据并非零退出。
   */
  it("单实例闸：接库之前抢锁、退出时放开、拒绝启动要留证据", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "utf8",
    );

    const acquireAt = source.indexOf("acquireInstanceLock({ version: runningVersionOf() })");
    const connectAt = source.indexOf("connectPersistence(settings)");
    expect(acquireAt).toBeGreaterThan(0);
    expect(connectAt).toBeGreaterThan(0);
    // 必须在连库 / 连网关之前挡住第二份（否则它已经抢了端口、连着同一个 SQLite）
    expect(acquireAt).toBeLessThan(connectAt);

    expect(source).toContain("releaseInstanceLock();");
    expect(source).toContain("writeDuplicateEvidence(");
    expect(source).toContain("duplicate bot instance detected: refusing to start");
    // 以非零退出码结束，别让「拒绝启动」看起来像正常退出
    expect(source).toContain("process.exitCode = 1;");
  });

  /**
   * 自检进程不参与单实例锁（0.27.1 的真机事故）：`--check` 只是「跑一遍加载」，
   * 旧进程还活着时它一抢锁就被拒 → 退出码 1 → 「自检 JSON ok:true 但退出码 1」→
   * 重启被取消、**健康的新构建被回滚**，版本再也升不上去。
   */
  it("自检进程不抢单实例锁（否则健康的新版本会被自己拦下并回滚）", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "utf8",
    );
    expect(source).toContain("const instanceLock = isStartupCheck()");
    expect(source).toContain("? { ok: true as const }");
  });

  /**
   * `.env` 热改项的一次性导入接线（ADR-0066）。
   *
   * 三件事必须同时成立：
   * ① 导入在 `isStartupCheck()` 早退**之后** —— 自检是只读演练，绝不能写库；
   * ② 导入失败（写不进去）**不能拦住启动**：库里旧值 + 内置默认照样能跑；
   * ③ 真的导入了要留痕：`platform_config_import` 审计 + 私信回执（`.env` 里可以删行了）。
   */
  it("配置导入接线：在自检早退之后、失败不拦启动、写审计 + 私信回执", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "utf8",
    );
    const checkAt = source.indexOf("if (isStartupCheck()) {");
    const importAt = source.indexOf("await importEnvSettingsOnce(");
    expect(checkAt).toBeGreaterThan(0);
    expect(importAt).toBeGreaterThan(checkAt);
    const importer = readFileSync(
      fileURLToPath(new URL("../src/app/boot/envImport.ts", import.meta.url)),
      "utf8",
    );
    expect(importer).toContain(
      "env setting import failed (keeping database values)",
    );
    expect(importer).toContain('action: "platform_config_import"');
    expect(importer).toContain("配置已从 .env 导入");
  });

  /**
   * 自检只读（ADR-0069）：`node dist/main.js --check` 会跑 `runtime.load()`，所以
   * **`load()` 里不能有任何写库动作** ——「给现有超管补默认通知订阅」这笔写库原本就在里面
   * （真机踩过：一次自检给 `notification_subscriptions` 插了 6 行）。它必须：
   * ① 从 `load()` 里挪走；② 由 `main.ts` 在**自检早退之后**显式调用。
   */
  it("自检只读：补默认通知订阅不在 load() 里、且在自检早退之后", () => {
    const mainSource = readFileSync(
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "utf8",
    );
    const runtimeSource = readFileSync(
      fileURLToPath(new URL("../src/app/runtime.ts", import.meta.url)),
      "utf8",
    );

    // ① load() 的函数体里不许再出现补订阅
    const loadStart = runtimeSource.indexOf("const load = async");
    const loadEnd = runtimeSource.indexOf("await writeQueue.flush();", loadStart);
    expect(loadStart).toBeGreaterThan(0);
    expect(loadEnd).toBeGreaterThan(loadStart);
    expect(runtimeSource.slice(loadStart, loadEnd)).not.toContain(
      "seedSuperAdminDefaults",
    );

    // ② 正常启动路径上显式调用，且在自检早退之后
    const checkAt = mainSource.indexOf("if (isStartupCheck()) {");
    const seedAt = mainSource.indexOf("runtime.seedSuperAdminNotifications()");
    expect(checkAt).toBeGreaterThan(0);
    expect(seedAt).toBeGreaterThan(checkAt);
    // 补完要立刻落库（写队列不 flush 就丢）
    expect(mainSource.slice(seedAt, seedAt + 120)).toContain("await runtime.flush()");
  });

  /**
   * ADR-0073（0.30.0 真机事故）：安装器的 `root` 原本可选、缺省「状态文件的上一级」，
   * 而状态文件缺省是 `data/deploy-state.json` ⇒ 生产装配忘了传时 `root` = **`data`**，
   * 整目录替换做在 `data/dist` 上、**live 产物一个字节没动**，却写下 `applied=0.30.0` +
   * 回执 + 「deployment applied」日志（三道自检全读旧 dist、全「通过」，直到
   * `/status proc` 露出「运行 0.29.1 / 记账 0.30.0」）。
   *
   * 现在 `deployRoot` 是**必填**，且生产装配必须是 `process.cwd()`（替换面 `dist/`、`web/dist/`、
   * `scripts/` 都在工作目录下）。这条守卫盯着「别再被漏掉或写错」。
   */
  it("部署包安装器的替换根必须显式 = process.cwd()（ADR-0073：报成功却没换产物）", () => {
    const deploymentSource = readFileSync(
      fileURLToPath(new URL("../src/app/boot/deployment.ts", import.meta.url)),
      "utf8",
    );
    const installerAt = deploymentSource.indexOf("new DeployInstaller({");
    expect(installerAt).toBeGreaterThan(0);
    const body = deploymentSource.slice(installerAt, deploymentSource.indexOf("});", installerAt));
    expect(body).toContain("deployRoot: process.cwd()");

    // 选项本身必填（缺省值就是那次事故的成因）—— 类型层面也钉住
    const source = readFileSync(
      fileURLToPath(new URL("../src/modules/ops/deployInstaller.ts", import.meta.url)),
      "utf8",
    );
    const optionsAt = source.indexOf("export interface DeployInstallerOptions {");
    expect(optionsAt).toBeGreaterThan(0);
    const options = source.slice(optionsAt, source.indexOf("graceMs?:", optionsAt));
    expect(options).toContain("deployRoot: string;");
    expect(options).not.toContain("deployRoot?:");
    expect(source).not.toContain("options.root ??");
  });

  /**
   * ADR-0074（用户口径 2026-10-15）：群里只有**本群审核员（120）及以上**会被响应，
   * 成员消息「只审不回」。门槛判定是 `EventRouter` 的**必填**依赖 —— 漏接线就会让
   * 「成员也能触发回复」悄悄回来（同 ADR-0073 的教训：忘传 = 静默降级）。
   */
  it("群消息响应门槛在生产装配里显式传入（ADR-0074）", () => {
    const runtimeSource = readFileSync(
      fileURLToPath(new URL("../src/app/runtime.ts", import.meta.url)),
      "utf8",
    );
    const at = runtimeSource.indexOf("new EventRouter(");
    expect(at).toBeGreaterThan(0);
    expect(runtimeSource.slice(at, at + 900)).toMatch(
      /new EventRouter\(\s*messageGuard,\s*(?:\/\/[^\n]*\n\s*)*permissions,/u,
    );

    // 构造函数本身必填（给缺省值 = 旧行为静默复活）
    const routerSource = readFileSync(
      fileURLToPath(new URL("../src/app/eventRouter.ts", import.meta.url)),
      "utf8",
    );
    expect(routerSource).toContain(
      "private readonly permissions: GroupLevelGate,",
    );
    expect(routerSource).not.toContain("permissions?: GroupLevelGate");
  });
});