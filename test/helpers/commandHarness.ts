import { FakeQQOfficialAPI } from "../../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../../src/kernel/config.js";
import { WriteQueue } from "../../src/infra/db/writeQueue.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CommandService } from "../../src/app/commandService.js";
import { AppealService } from "../../src/modules/sanctions/appeals.js";
import { AuditLogStore } from "../../src/modules/audit/audit.js";
import { BlacklistService } from "../../src/modules/blacklist/blacklist.js";
import { ModerationNotifier } from "../../src/modules/sanctions/moderationNotifier.js";
import { PunishmentService } from "../../src/modules/sanctions/punishments.js";
import { ClassAliasService } from "../../src/modules/profile/classAliases.js";
import { DisplayNameService } from "../../src/modules/identity/displayNames.js";
import { GroupConfigStore } from "../../src/modules/rules/groupConfig.js";
import { IdentityMapService } from "../../src/modules/identity/identityMap.js";
import { JoinApprovalService } from "../../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../../src/modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../../src/modules/join/joinAuditSync.js";
import { MemberRoster } from "../../src/modules/profile/memberRoster.js";
import { EveryoneMentionService } from "../../src/modules/notifications/everyoneMention.js";
import { NotificationService } from "../../src/modules/notifications/notifications.js";
import { NotifyTopicLevelStore } from "../../src/modules/notifications/notifyTopics.js";
import { PermissionService } from "../../src/modules/permissions/permissions.js";
import { RichMessageSender } from "../../src/bot/richMessages.js";
import { ShortCodeService } from "../../src/modules/identity/shortCodes.js";
import { StopService } from "../../src/modules/ops/stop.js";
import { UserProfileService } from "../../src/modules/profile/userProfiles.js";
import { beforeEach } from "vitest";

/**
 * CommandService 测试共享夹具。
 *
 * 用 `export let` + `beforeEach` 的活绑定模式：测试文件 import 这些名字后
 * 每次用例前都会被重新装配，测试体无需改动即可在多个文件间共享同一套装配逻辑。
 */

export let auditLog: AuditLogStore;
export let joinAudit: JoinAuditService;
export let configStore: GroupConfigStore;
export let identityMap: IdentityMapService;
export let permissions: PermissionService;
export let api: FakeQQOfficialAPI;
export let joinApproval: JoinApprovalService;
export let joinSync: JoinRequestSyncService;
export let notifications: NotificationService;
export let service: CommandService;
export let shortCodes: ShortCodeService;
/** `/restart` 钩子的调用记录（每次 beforeEach 清空）。 */
export const restartRequests: Array<{ requestedBy: string }> = [];
/** `/stop`（立即停机）钩子的调用记录（每次 beforeEach 清空）—— 测试里绝不真的退出进程。 */
export const stopRequests: Array<{ requestedBy: string; reason?: string | undefined }> = [];
/** 停机 / 静默状态（每个用例一个临时状态文件，别碰仓库里的 `data/`）。 */
export let stopService: StopService;
/** §A5 黑名单（本群 / 全局）。 */
export let blacklist: BlacklistService;
/** §B7 处罚记录与卡片动作。 */
export let punishments: PunishmentService;
/** §B8 申诉记录。 */
export let appeals: AppealService;
/** 处罚 / 申诉私信推送（用订阅表 `punish` 频道）。 */
export let moderationNotifier: ModerationNotifier;

  /** 最近一条发给某人的私信正文（`/whois` 结果只走私信）。 */
export function privateText(userId: string): string {
    const message = api.sentPrivateMessages
      .filter((item) => item.userOpenid === userId)
      .at(-1);
    return String(message?.markdown ?? message?.content ?? "");
  }

  /** 带富消息发送器的服务（`/testat` 需要纯文本通道）。 */
export function withSender(): CommandService {
    shortCodes = new ShortCodeService();
    return new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval,
      joinSync,
      auditLog,
      identityMap,
      notifications,
      display: new DisplayNameService(identityMap, shortCodes),
      richMessages: new RichMessageSender(api),
      everyoneMention: new EveryoneMentionService({
        sender: new RichMessageSender(api),
        enabled: () => false,
      }),
    });
  }

  /** 带短码展示的服务：生产装配路径（DisplayNameService）的最小替身。 */
export function withShortCodes(): CommandService {
    shortCodes = new ShortCodeService();
    return new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval,
      joinSync,
      auditLog,
      identityMap,
      notifications,
      display: new DisplayNameService(identityMap, shortCodes),
    });
  }

  /** 同时装配短码展示、个人资料与班级别名的替身。 */
export function withProfiles(): {
    svc: CommandService;
    profiles: UserProfileService;
    aliases: ClassAliasService;
  } {
    shortCodes = new ShortCodeService();
    const roster = MemberRoster.fromIndex({
      classes: ["材化2211", "环工2414"],
      majors: ["材料化学", "环境工程"],
      classInfo: {
        材化2211: {
          major: "材料化学",
          college: "化学与生命科学学院",
          year: "2022",
        },
        环工2414: {
          major: "环境工程",
          college: "环境科学与工程学院",
          year: "2024",
        },
      },
    });
    const profiles = new UserProfileService();
    profiles.setRoster(roster);
    const aliases = new ClassAliasService();
    aliases.setRoster(roster);
    const svc = new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval,
      joinSync,
      auditLog,
      identityMap,
      notifications,
      userProfiles: profiles,
      classAliases: aliases,
      display: new DisplayNameService(identityMap, shortCodes),
    });
    return { svc, profiles, aliases };
  }

export function scopedShortCodeLabel(
    kind: "user" | "group" | "join_request",
    targetId: string,
  ): string {
    return shortCodes.label(kind, targetId);
  }

  beforeEach(() => {
    restartRequests.length = 0;
    stopRequests.length = 0;
    stopService = new StopService(
      join(tmpdir(), `qqops-stop-${Date.now()}-${Math.random().toString(16).slice(2)}.json`),
    );
    auditLog = new AuditLogStore();
    permissions = new PermissionService({
      superAdminIds: new Set(["root"]),
      groupAdminIds: new Map([["g1", new Set(["admin"])]]),
      moderatorIds: new Map([["g1", new Set(["mod"])]]),
    });
    joinAudit = new JoinAuditService(auditLog);
    configStore = new GroupConfigStore({
      groupId: "__default__",
      keywords: ["广告"],
    });
    api = new FakeQQOfficialAPI();
    joinSync = new JoinRequestSyncService(api, joinAudit, { minIntervalMs: 0 });
    identityMap = new IdentityMapService();
    identityMap.bindUser("member", "10001");
    identityMap.bindUser("mod", "10002");
    identityMap.bindUser("admin", "10003");
    identityMap.bindUser("root", "10004");
    identityMap.bindUser("u3", "10005");
    identityMap.bindUser("u4", "10006");
    identityMap.bindGroup("g1", "654321");
    notifications = new NotificationService(api, permissions, {
      identityMap,
      configStore,
      notifyTopics: new NotifyTopicLevelStore(),
    });
    // §A5：本群黑名单在 g1 生效；全局黑名单踢出所有绑定群（测试里就是 g1）。
    blacklist = new BlacklistService(api, {
      auditLog,
      listBoundGroups: () => ["g1"],
    });
    moderationNotifier = new ModerationNotifier({
      notifications,
      permissions,
      groupLabel: (groupId) => identityMap.getGroupNumber(groupId) ?? groupId,
      userLabel: (userId) => identityMap.getQq(userId) ?? userId,
    });
    punishments = new PunishmentService(api, blacklist, {
      auditLog,
      notifier: moderationNotifier,
    });
    appeals = new AppealService();
    joinApproval = new JoinApprovalService(
      api,
      joinAudit,
      configStore,
      undefined,
      blacklist,
    );
    service = new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval,
      joinSync,
      auditLog,
      identityMap,
      notifications,
      blacklist,
      punishments,
      appeals,
      moderationNotifier,
      // `/status proc` 的进程全套卡依赖它（settings + 写队列计数）
      diagnostics: { settings: loadSettings({}), writeQueue: new WriteQueue() },
      // `/restart` 的钩子替身：测试断言「谁请求了重启」，绝不真的退出进程
      restart: {
        available: true,
        preflight: () => undefined,
        request: (info) => {
          restartRequests.push(info);
          return true;
        },
      },
      // `/stop` 的替身（ADR-0070）：同样只记录，不退出进程
      stop: stopService,
      stopProcess: {
        available: true,
        request: (info) => {
          stopRequests.push({ requestedBy: info.requestedBy, ...(info.reason !== undefined ? { reason: info.reason } : {}) });
          return true;
        },
      },
    });
  });
