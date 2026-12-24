import { startAdminApiIfEnabled } from "./app/boot/adminApi.js";
import { createDeployment } from "./app/boot/deployment.js";
import { importEnvSettingsOnce } from "./app/boot/envImport.js";
import { createEventGateway, startGateway } from "./app/boot/gateway.js";
import { createPeriodicTasks } from "./app/boot/periodicTasks.js";
import { installCrashGuard } from "./app/boot/crashGuard.js";
import { createRestartFlow, type RestartFlow } from "./app/boot/restartFlow.js";
import { finishStartupCheck } from "./app/boot/selfCheck.js";
import { createShutdown } from "./app/boot/shutdown.js";
import {
  announceKeptSilent,
  announceRestartIfAny,
  announceStartupReport,
  announceRollbackIfAny,
} from "./app/boot/startupNotices.js";
import { connectPersistence } from "./app/persistence.js";
import { createRuntime } from "./app/runtime.js";
import { toRuntimeRepositories } from "./app/runtimeTypes.js";
import {
  captureRunningBuildInfo,
  captureRunningVersion,
  distFingerprint,
  runningVersionOf,
} from "./kernel/buildInfo.js";
import { drainBackgroundTasks, runInBackground } from "./kernel/backgroundTasks.js";
import { hasQqCredentials, loadSettings } from "./kernel/config.js";
import { loadEnvFile } from "./kernel/env.js";
import { formatError } from "./kernel/errors.js";
import { closeLogging, configureLogging, getLogger } from "./kernel/logger.js";
import { TickScheduler } from "./kernel/tickScheduler.js";
import { combineDeployControls } from "./modules/ops/deployControl.js";
import { snapshotDist } from "./modules/ops/distSnapshot.js";
import {
  acquireInstanceLock,
  releaseInstanceLock,
  writeDuplicateEvidence,
} from "./modules/ops/instanceLock.js";
import {
  isStartupCheck,
  writeStartupCheckFile,
} from "./modules/ops/startupCheck.js";

async function main(): Promise<void> {
  loadEnvFile();
  const settings = loadSettings();
  // 先把「本进程运行的版本」固化下来：部署监测要拿它和磁盘版本比
  // （`appVersion()` 读磁盘，部署后会变成新版本，不固化就永远不会触发自动重启）。
  captureRunningVersion();
  // 同一刻固化「这份进程加载的产物内容」：只看版本号会在「新代码已落地、package.json 还没落地」
  // 的上传窗口里白跳一次重启，指纹能把「版本号变了」与「代码真的换了」分开（见 distFingerprint）。
  const bootFingerprint = distFingerprint();
  // 构建自证（ADR-0065）：产物包里的 `dist/build-info.json` 也在此刻固化 ——
  // 部署替换 `dist/` 之后磁盘上的是新版本的，现读会把「运行中的构建」标错。
  const bootBuildInfo = captureRunningBuildInfo();
  configureLogging({
    level: settings.logLevel,
    file: settings.logFile,
    console: settings.logConsole,
    color: settings.logColor,
  });
  const log = getLogger("main");
  // 现场自证三件套：跑的是哪个版本、哪份产物（指纹）、哪次构建（commit）。
  log.info("running build identity", {
    version: runningVersionOf(),
    distFingerprint: bootFingerprint ?? "unavailable",
    buildInfoCommit: bootBuildInfo?.commit || "unknown",
  });

  /**
   * 单实例闸：**同一个应用目录只允许一份机器人进程**（见 ADR-0064）。
   *
   * ⚠️ **自检进程（`--check`）不参与这把锁**：它只是「跑一遍加载、看看能不能起来」，
   * 从来就不是第二个服务进程。真机踩过（0.27.1 的自检被自己拦下）：旧进程还活着（它没有锁，
   * 因为它是更早的版本启动的），自检进程一进来就抢锁 → 被拒 → **退出码 1**，
   * 于是「自检 JSON 明明写着 ok:true、退出码却是 1」→ 重启被取消、**健康的新构建被回滚**，
   * 版本再也升不上去。所以这里用 `isStartupCheck()` 短路掉抢锁。
   */
  const instanceLock = isStartupCheck()
    ? { ok: true as const }
    : acquireInstanceLock({ version: runningVersionOf() });
  if (!instanceLock.ok) {
    log.error("duplicate bot instance detected: refusing to start", {
      pid: process.pid,
      holderPid: instanceLock.holder.pid,
      holderStartedAt: instanceLock.holder.startedAt,
      holderVersion: instanceLock.holder.version,
      hint: "同一个应用目录只能跑一份：ps -ef | grep dist/main.js 只留一行",
    });
    writeDuplicateEvidence({
      holder: instanceLock.holder,
      pid: process.pid,
    });
    process.exitCode = 1;
    await closeLogging();
    return;
  }

  const persistence = await connectPersistence(settings);
  /**
   * 重启 / 停机流程、调度器都比 `runtime` **晚创建**，而命令层与管理 API 在 `runtime`
   * 里就要用到它们：先放可空引用，用的时候现取（没建好之前的请求直接忽略）。
   */
  let restartFlow: RestartFlow | undefined;
  let scheduler: TickScheduler | undefined;
  // 部署监测与包安装器反过来先于 `runtime` 创建（`runtime` 需要它们的控制面）
  const { watcher: deployWatcher, installer: deployInstaller } =
    createDeployment(() => runtime, bootFingerprint);

  const runtime = createRuntime(settings, {
    onRestartRequested: (info) => restartFlow?.restart(info),
    // `/stop`（立即停机）：命令层只调这个钩子，真正退出由 `restartFlow` 负责（不自启）
    onStopRequested: (info) => restartFlow?.stop(info) ?? false,
    // 两条「新版本」来源（包模式 / 逐文件模式）合成同一个控制面：
    // 卡片按钮与后台「状态」页都只认它（包模式优先 —— 它还要替换产物）。
    deploy: combineDeployControls([deployInstaller, deployWatcher]),
    installer: {
      rollback: () => deployInstaller.rollback(),
      rollbackTarget: () => deployInstaller.rollbackTarget(),
      appliedVersion: () => deployInstaller.appliedVersion(),
    },
    // 周期任务监测（管理 API `/api/tasks`）：调度器在下面才创建，所以这里传「取值函数」，
    // 请求进来时现取（见 `RuntimeDependencies.tickTasks`）。
    tickTasks: () => scheduler?.snapshot(),
    // 整份持久化对象直接透传：RuntimeRepositories 是它的结构化子集。
    // 逐个列举键会漏 —— 0.23.0 就这么漏过 privacy 与 adminTokens（`/data` 与 `/admin login`
    // 在真机上直接报「未装配」）；现在装配只发生在 createRepositories() 一处。
    ...(persistence
      ? { repositories: toRuntimeRepositories(persistence) }
      : {}),
    migration: persistence?.migration,
    // 管理 API 的 `/api/status` 要展示数据库类型（内存模式为 undefined）
    databaseDriver: persistence?.driver,
  });
  if (persistence) {
    await runtime.load();
  }
  // 自检模式（层 4A）：只跑到「加载完成」，不接网关、不起定时器、不发重启回执，
  // 用退出码告诉调用方（`scripts/respawn.mjs`）这个版本到底能不能起来。
  if (isStartupCheck()) {
    await finishStartupCheck(runtime, persistence);
    return;
  }
  installCrashGuard({
    flush: () => runtime.flush(),
    exit: (code) => process.exit(code),
  });
  // 超管专属话题「默认开」：给现有全局超管补订阅行（**写库**，ADR-0069）。
  // 放在自检早退**之后**：`--check` 是「这份构建能不能起来」的只读演练，不该顺手改持久化状态
  // （真机踩过：一次自检给 `notification_subscriptions` 插了 6 行）。所以它也不能留在
  // `runtime.load()` 里 —— 只读巡检进程同样会跑 `load()`。补完立刻 flush 落库。
  runtime.seedSuperAdminNotifications();
  await runtime.flush();
  // 停机 / 静默（ADR-0070）：留痕清理 + 启动时的可见性。
  // ① 上次是被 `/stop` 停的 → 记一条；刚停就被守护进程拉起的保持静默（ADR-0111）；
  // ② 现在仍在静默期 / 永久静默 → 明确记一条「只有超管会被服务」，免得以为机器人坏了。
  const stoppedBefore = runtime.stop.settleStoppedMarker();
  if (stoppedBefore) {
    log.warn("previous run was stopped by /stop", {
      by: stoppedBefore.state.setBy,
      at: stoppedBefore.state.setAt,
      keptSilent: stoppedBefore.keptSilent,
    });
  }
  if (runtime.stop.silenced()) {
    log.warn("starting in silence mode: only super admins will be served", {
      until: runtime.stop.current()?.until ?? "forever",
    });
  }
  // `.env` 里热改项的**一次性导入**（ADR-0066）：把老部署写在 `.env` 里的那些项写库一次，
  // 保证升级瞬间「行为不漂移」；此后一切以库为准（`.env` 删掉这些行也没有影响）。
  // 同样放在自检返回**之后**：自检（`--check`）既不导入、也不写导入留痕。
  await importEnvSettingsOnce(runtime, persistence !== undefined);
  // 层 4B：本构建已经初始化成功 → 留一份「上一次能起来」的快照，供下次自检失败时回滚
  snapshotDist();
  // 启动类私信放到后台发：发一条线上要约 1 秒，排在前面会推迟接收 QQ 事件
  // （自动更新后的首次启动实测多等了 1.2 秒）。三者按顺序发，互不影响。
  runInBackground("startup-notices", async () => {
    // 层 1 / 层 3 的可见性：模块降级、迁移失败都私信超管（通知模块没起来就只留日志）
    await announceStartupReport(runtime, persistence?.migration);
    // 助手刚回滚过的话，告诉超管「现在跑的是上一版、新版本为什么没起来」
    await announceRollbackIfAny(runtime);
    // 上次 `/restart` 留下的回执：给发起人私信一条「已重启」（说明进程管理器真的拉回来了）
    await announceRestartIfAny(runtime);
    if (stoppedBefore?.keptSilent) {
      await announceKeptSilent(runtime, stoppedBefore.state.setBy);
    }
  });

  /**
   * 管理 API（E1-d）：在机器人进程内起**第二个回环监听口**（默认 `127.0.0.1:8787`），
   * 与 webhook 端口互不相干；读写都走上面这一份服务图（同一份内存态、同一个 tick）。
   *
   * 端口被占 / 监听失败只记错误，**不让机器人起不来**（管理面是旁路能力）；
   * 自检模式在上面已经 return，不会占端口。
   */
  const adminApiHost = await startAdminApiIfEnabled(runtime);

  log.info("qq-group-ops Node.js runtime");
  log.info("configuration loaded", {
    qqCredentialsConfigured: hasQqCredentials(settings),
    runtimeMode: runtime.mode,
    databaseDriver: persistence?.driver ?? "memory",
    // 热配置项打印**生效值**（可能是 /config 覆盖过的）
    rawMessageRetentionDays: runtime.platform.get("rawMessageRetentionDays"),
    auditLogRetentionDays: runtime.platform.get("auditLogRetentionDays"),
    appealHoldMinutes: runtime.platform.get("appealHoldMinutes"),
    logLevel: settings.logLevel,
    logFile: settings.logFile,
  });

  if (runtime.mode === "fake") {
    log.warn("fake mode: official WebSocket gateway not started");
    await drainBackgroundTasks();
    await runtime.flush();
    // 管理 API 的监听口是在上面起的（假模式也允许，方便本地排查）：这里必须先把它关掉。
    // 否则监听口会把事件循环留住、进程不退出，而接下来 `persistence.close()` 已经把库关了 ——
    // 症状就是「/healthz 正常，任何要读库的接口都 500 `database is not open`」。
    await adminApiHost?.close();
    await persistence?.close();
    await closeLogging();
    return;
  }

  const deployment = { watcher: deployWatcher, installer: deployInstaller };
  const tasks = createPeriodicTasks(runtime, deployment, settings.databaseTarget);
  scheduler = tasks;

  const gateway = createEventGateway(settings, runtime);
  // 停机与信号处理先装好：接上事件后马上可能收到 `/restart` 或 SIGTERM
  const shutdown = createShutdown({
    steps: [
      {
        name: "stop-timers",
        run: () => {
          tasks.stop();
          deployWatcher.stop();
        },
      },
      { name: "admin-api", run: () => adminApiHost?.close() },
      { name: "gateway", run: () => gateway.stop() },
      { name: "periodic-tasks", run: () => tasks.idle() },
      {
        name: "background-tasks",
        run: () => drainBackgroundTasks(),
        timeoutMs: 12_000,
      },
      { name: "flush", run: () => runtime.flush(), timeoutMs: 15_000 },
      { name: "database", run: () => persistence?.close() },
      // 库关好了才放开单实例锁：早放的话，新进程会读到还没写完的数据
      {
        name: "instance-lock",
        run: () => {
          releaseInstanceLock();
        },
      },
      { name: "logging", run: () => closeLogging() },
    ],
    exit: () => process.exit(0),
  });
  restartFlow = createRestartFlow({ runtime, deployWatcher, shutdown });
  process.once("SIGINT", () => {
    void shutdown();
  });
  process.once("SIGTERM", () => {
    void shutdown();
  });

  const cacheStatus = await runtime.api.cacheStatus?.();
  log.info("bot cache status", {
    ...cacheStatus,
    cacheFile: settings.qqBotCacheFile || "（仅内存）",
  });
  // 先接事件、同时跑首轮周期任务：首轮里的入群对账要等 QQ 接口（线上约 0.7 秒），
  // 排在前面会让这段时间的回调全部落空。对账与实时申请并发是平时就有的情况，已按申请去重。
  await Promise.all([
    startGateway(runtime, gateway),
    tasks.runOnce().then(() => tasks.start()),
  ]);
  log.info("event gateway started", { mode: settings.eventMode });
}

void main().catch((error: unknown) => {
  const message = formatError(error);
  console.error(message);
  // 自检模式下的硬失败要留证据：助手读到 `ok:false` 就不会拉起新进程
  if (isStartupCheck()) {
    writeStartupCheckFile({ ok: false, error: message });
  }
  process.exitCode = 1;
});
