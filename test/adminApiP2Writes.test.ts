import { describe, expect, it } from "vitest";

import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { createAdminApiBackend } from "../src/adminApi/backend.js";
import type { AdminApiBackend } from "../src/adminApi/backend.js";
import { createAdminApiEntities } from "../src/adminApi/entityRef.js";
import { AdminApiRequestError } from "../src/adminApi/errors.js";
import { loadSettings } from "../src/kernel/config.js";
import { drainBackgroundTasks } from "../src/kernel/backgroundTasks.js";
import type { ModerationNotifier } from "../src/modules/sanctions/moderationNotifier.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { applyActivitySettingValue } from "../src/modules/activity/activitySettings.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import { AppealService } from "../src/modules/sanctions/appeals.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { BlacklistService } from "../src/modules/blacklist/blacklist.js";
import { ClassAliasService } from "../src/modules/profile/classAliases.js";
import { MemberRoster } from "../src/modules/profile/memberRoster.js";
import { GroupConfigStore, DEFAULT_GROUP_ID } from "../src/modules/rules/groupConfig.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { NotificationService } from "../src/modules/notifications/notifications.js";
import { NotifyTopicLevelStore } from "../src/modules/notifications/notifyTopics.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { PlatformSettingsStore } from "../src/modules/settings/platformSettings.js";
import { PunishmentService } from "../src/modules/sanctions/punishments.js";

/**
 * 管理后台 **P2 写操作**（处罚动作 / 黑名单增删 / 申诉复核）。
 *
 * 口径是「与指令层同源」：同一个领域服务、同样的门槛（本群 120 / 全局 240）、
 * 同样的连带效果（处置即把该处罚下待处理申诉判为已通过；通过申诉 = 撤销处罚），
 * 区别只在**入口**（浏览器）+ 每条都写 `admin_api:*` 审计。
 */
interface Harness {
  backend: AdminApiBackend;
  api: FakeQQOfficialAPI;
  auditLog: AuditLogStore;
  joinAudit: JoinAuditService;
  punishments: PunishmentService;
  blacklist: BlacklistService;
  appeals: AppealService;
  permissions: PermissionService;
  configStore: GroupConfigStore;
  classAliases: ClassAliasService;
  activity: ActivityService;
  /** 改活动字段时跑到的副作用（满员广播 / 变更私信），用来验证「与指令层同源」。 */
  activityEffects: string[];
}

function harness(
  overrides: {
    moderationNotifier?: ModerationNotifier;
    createActivityShareLink?: () => Promise<string>;
  } = {},
): Harness {
  const api = new FakeQQOfficialAPI();
  const writeQueue = new WriteQueue();
  const activityEffects: string[] = [];
  const auditLog = new AuditLogStore();
  const joinAudit = new JoinAuditService(auditLog);
  const configStore = new GroupConfigStore({ groupId: DEFAULT_GROUP_ID });
  const permissions = new PermissionService({
    superAdminIds: new Set(["boss"]),
  });
  permissions.grantModerator("g1", "mod");
  permissions.grantGroupAdmin("g1", "admin");
  const blacklist = new BlacklistService(api, { auditLog, queue: writeQueue });
  const punishments = new PunishmentService(api, blacklist, {
    auditLog,
    queue: writeQueue,
  });
  const appeals = new AppealService({ queue: writeQueue });
  const classAliases = new ClassAliasService();
  const activity = new ActivityService();
  // 别名类型判定依赖班级库（线上来自 class:index）；测试里给一份最小索引
  classAliases.setRoster(
    MemberRoster.fromIndex({
      classes: ["材化2211", "环境类2214"],
      majors: ["材料化学", "环境工程"],
      classInfo: {
        材化2211: {
          major: "材料化学",
          college: "化学与生命科学学院",
          year: "2022",
        },
        环境类2214: {
          major: "环境工程",
          college: "环境科学与工程学院",
          year: "2022",
        },
      },
    }),
  );
  const backend = createAdminApiBackend({
    permissions,
    auditLog,
    joinAudit,
    joinApproval: new JoinApprovalService(api, joinAudit, configStore),
    configStore,
    activity,
    activityExport: new ActivityExportService({
      profiles: { get: () => undefined },
    }),
    // 指令层的 `applyActivitySetting` 需要完整 `AdminCommandContext`（测试里没有），
    // 用同一个「共享解析 + 执行」入口（`applyActivitySettingValue`）复刻，副作用只记录不真发。
    updateActivitySetting: async (activityId, field, value) =>
      applyActivitySettingValue(
        activity,
        activity.getActivity(activityId),
        field,
        value,
        {
          notify: true,
          announceFull: async (id) => {
            activityEffects.push(`announceFull:${id}`);
          },
          notifyParticipants: (_updated, changedField) => {
            activityEffects.push(`notify:${changedField}`);
          },
        },
      ),
    database: "sqlite",
    platform: new PlatformSettingsStore(loadSettings({ APPEAL_HOLD_MINUTES: "15" })),
    entities: createAdminApiEntities({
      qqOf: (userId) => ({ u1: "10001", mod: "10003" })[userId],
      groupNumberOf: (groupId) => ({ g1: "50001" })[groupId],
    }),
    punishments,
    blacklist,
    appeals,
    classAliases,
    ...overrides,
  });
  return {
    backend,
    api,
    auditLog,
    joinAudit,
    punishments,
    blacklist,
    appeals,
    permissions,
    configStore,
    classAliases,
    activity,
    activityEffects,
  };
}

/** 建一条处罚（带禁言，便于验证撤销效果）。 */
async function seedPunishment(h: Harness): Promise<string> {
  const record = await h.punishments.create({
    groupId: "g1",
    userId: "u1",
    actorId: "bot",
    source: "keyword",
    ruleReason: "广告",
    actions: {
      recalled: true,
      muted: true,
      muteDurationSeconds: 600,
      kicked: false,
      blacklist: "",
    },
  });
  return record.recordId;
}

describe("管理 API P2：处罚动作", () => {
  it("解除处罚：状态变 released、写审计、并把待处理申诉判为已通过", async () => {
    const h = harness();
    const recordId = await seedPunishment(h);
    // 当事人提过一条申诉（待处理）
    const submitted = await h.appeals.submit({
      punishment: h.punishments.get(recordId)!,
      userId: "u1",
      reason: "手滑了",
    });

    const result = await h.backend.punish({
      code: recordId,
      action: "release",
      actorId: "mod",
      note: "申诉通过",
    });

    expect(result.ok).toBe(true);
    expect(result.punishment.status).toBe("released");
    // 「处置即回应申诉」：与指令层一致
    expect(result.acceptedAppeals).toBe(1);
    expect(h.appeals.get(submitted.appeal.appealId)?.status).toBe("accepted");
    const audit = h.auditLog
      .all()
      .find((row) => row.action === "admin_api:punish_release");
    expect(audit?.actorId).toBe("mod");
    expect(audit?.targetUserId).toBe("u1");
  });

  it("改禁言时长：0 = 解除禁言，动作摘要跟着变", async () => {
    const h = harness();
    const recordId = await seedPunishment(h);

    const result = await h.backend.punish({
      code: recordId,
      action: "mute",
      actorId: "mod",
      seconds: 0,
    });

    expect(result.ok).toBe(true);
    expect(result.punishment.actions).not.toContain("禁言");
    expect(h.auditLog.all().some((row) => row.action === "admin_api:punish_mute")).toBe(
      true,
    );
  });

  it("移出群：调官方接口并写审计（不可逆动作）", async () => {
    const h = harness();
    const recordId = await seedPunishment(h);

    const result = await h.backend.punish({
      code: recordId,
      action: "kick",
      actorId: "mod",
    });

    expect(result.ok).toBe(true);
    expect(h.api.removedMembers).toEqual([["g1", "u1"]]);
    expect(result.punishment.actions).toContain("移出群");
  });

  it("拉黑：本群 120 可以；全局要平台超管 240", async () => {
    const h = harness();
    const recordId = await seedPunishment(h);

    const group = await h.backend.punish({
      code: recordId,
      action: "blacklist",
      actorId: "mod",
      scope: "group",
      reason: "屡犯",
    });
    expect(group.ok).toBe(true);
    expect(h.blacklist.hasGroup("g1", "u1")).toBe(true);

    const otherId = await seedPunishment(h);
    await expect(
      h.backend.punish({
        code: otherId,
        action: "blacklist",
        actorId: "mod",
        scope: "global",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);

    const global = await h.backend.punish({
      code: otherId,
      action: "blacklist",
      actorId: "boss",
      scope: "global",
    });
    expect(global.ok).toBe(true);
    expect(h.blacklist.hasGlobal("u1")).toBe(true);
  });

  it("不在本群 120 的人被拒，并写一条拒绝审计", async () => {
    const h = harness();
    const recordId = await seedPunishment(h);

    await expect(
      h.backend.punish({ code: recordId, action: "kick", actorId: "nobody" }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
    expect(h.auditLog.all().map((row) => row.action)).toContain("admin_api:denied");
  });

  it("短码不存在 → 404 语义（不是静默成功）", async () => {
    const h = harness();

    await expect(
      h.backend.punish({ code: "NOPE1", action: "release", actorId: "mod" }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
  });
});

describe("管理 API P2：黑名单增删", () => {
  it("本群加入：写审计、并把人移出群", async () => {
    const h = harness();

    const result = await h.backend.addBlacklist({
      scope: "group",
      groupId: "g1",
      userId: "u1",
      actorId: "mod",
      reason: "广告",
    });

    expect(result).toMatchObject({
      action: "add",
      ok: true,
      scope: "group",
      groupId: "g1",
      userId: "u1",
    });
    expect(h.blacklist.hasGroup("g1", "u1")).toBe(true);
    expect(h.api.removedMembers).toContainEqual(["g1", "u1"]);
    expect(
      h.auditLog.all().some((row) => row.action === "admin_api:blacklist_add"),
    ).toBe(true);
  });

  it("全局加入要 240；解除本群 120 即可", async () => {
    const h = harness();
    await expect(
      h.backend.addBlacklist({
        scope: "global",
        userId: "u1",
        actorId: "mod",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);

    await h.backend.addBlacklist({
      scope: "global",
      userId: "u1",
      actorId: "boss",
      reason: "屡犯",
    });
    expect(h.blacklist.hasGlobal("u1")).toBe(true);

    const removed = await h.backend.removeBlacklist({
      scope: "global",
      userId: "u1",
      actorId: "boss",
    });
    expect(removed).toMatchObject({ action: "remove", ok: true });
    expect(h.blacklist.hasGlobal("u1")).toBe(false);

    await h.backend.addBlacklist({
      scope: "group",
      groupId: "g1",
      userId: "u1",
      actorId: "mod",
    });
    const groupRemoved = await h.backend.removeBlacklist({
      scope: "group",
      groupId: "g1",
      userId: "u1",
      actorId: "mod",
    });
    expect(groupRemoved.ok).toBe(true);
    expect(h.blacklist.hasGroup("g1", "u1")).toBe(false);
  });

  it("解除一个不在名单里的人：ok=false 但写审计（不是异常）", async () => {
    const h = harness();

    const result = await h.backend.removeBlacklist({
      scope: "group",
      groupId: "g1",
      userId: "nobody",
      actorId: "mod",
    });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("不在");
    expect(
      h.auditLog.all().some((row) => row.action === "admin_api:blacklist_remove"),
    ).toBe(true);
  });
});

describe("管理 API P2：通知门槛与测试推送", () => {
  function notifyHarness(): Harness & {
    notifications: NotificationService;
    notifyTopics: NotifyTopicLevelStore;
  } {
    const h = harness();
    const subscriptions = [
      { userId: "u1", scope: "join:__all__" },
      { userId: "u1", scope: "punish:g1" },
    ];
    const queue = new WriteQueue();
    const notifyTopics = new NotifyTopicLevelStore(
      {
        async findAll() {
          return [];
        },
        async save() {
          // 测试不需要落库
        },
        async remove() {
          // 测试不需要删行
        },
      },
      queue,
    );
    const notifications = new NotificationService(h.api, h.permissions, {
      // 与运行时同一份装配：门槛存储既给推送服务（判门槛）也给管理后端（改门槛）
      notifyTopics,
      subscriptions: {
        async findAll() {
          return subscriptions;
        },
        async save() {
          // 测试不需要写订阅
        },
        async remove() {
          // 测试不需要删订阅
        },
      },
      deliveries: {
        async findAll() {
          return [];
        },
        async save() {
          // 测试不需要写投递
        },
        async deleteOlderThan() {
          // 测试不需要清理
        },
      },
    });
    const backend = createAdminApiBackend({
      permissions: h.permissions,
      auditLog: h.auditLog,
      joinAudit: h.joinAudit,
      joinApproval: new JoinApprovalService(
        h.api,
        h.joinAudit,
        new GroupConfigStore({ groupId: DEFAULT_GROUP_ID }),
      ),
      configStore: new GroupConfigStore({ groupId: DEFAULT_GROUP_ID }),
      activity: new ActivityService(),
      activityExport: new ActivityExportService({
        profiles: { get: () => undefined },
      }),
      notifications,
      notifyTopics,
      notificationSubscriptions: {
        async findAll() {
          return subscriptions;
        },
      } as never,
    });
    return { ...h, backend, notifications, notifyTopics };
  }

  it("改门槛：平台超管才行；写审计；返回的视图带当前门槛与订阅计数", async () => {
    const h = notifyHarness();

    await expect(
      h.backend.setNotifyLevel({ topic: "join", level: 130, actorId: "mod" }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);

    const result = await h.backend.setNotifyLevel({
      topic: "join",
      level: 140,
      actorId: "boss",
    });

    expect(result.message).toContain("入群申请");
    const join = result.topics.find((topic) => topic.topic === "join");
    expect(join).toMatchObject({ level: 140, allScope: 1, groupScopes: 0 });
    // 提示文案与订阅计数都在（界面直接用，不需要再取一次）
    expect(join?.hint).toBeTruthy();
    expect(h.notifications.topicLevel("join")).toBe(140);
    expect(
      h.auditLog.all().some((row) => row.action === "admin_api:notify_level"),
    ).toBe(true);
  });

  it("未知话题 / 非法数值都明确报错", async () => {
    const h = notifyHarness();

    await expect(
      h.backend.setNotifyLevel({ topic: "nope", level: 130, actorId: "boss" }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
    await expect(
      h.backend.setNotifyLevel({ topic: "join", level: 999, actorId: "boss" }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
  });

  it("恢复默认：写审计", async () => {
    const h = notifyHarness();
    await h.backend.setNotifyLevel({ topic: "join", level: 140, actorId: "boss" });

    const result = await h.backend.resetNotifyLevels("boss");

    expect(result.message).toContain("恢复默认");
    expect(
      h.auditLog
        .all()
        .some((row) => row.action === "admin_api:notify_level_reset"),
    ).toBe(true);
  });

  it("测试推送只发给自己：失败时把原因带回来", async () => {
    const h = notifyHarness();

    const ok = await h.backend.sendNotifyTest({ userId: "mod" });
    expect(ok.ok).toBe(true);
    expect(
      h.auditLog.all().some((row) => row.action === "admin_api:notify_test"),
    ).toBe(true);

    h.api.failPrivateRichMessages = true;
    h.api.failPrivateKeyboardMessages = true;
    h.api.failPrivateMessages = true;
    const failed = await h.backend.sendNotifyTest({ userId: "mod" });
    expect(failed.ok).toBe(false);
    expect(failed.message).toContain("没发出去");
  });
});

describe("管理 API P2：规则关键词与恢复继承", () => {
  it("加词：逐词校验（空 / 超长 / 重复跳过并如实报告），成功写审计", async () => {
    const h = harness();

    const result = await h.backend.addRuleKeywords({
      groupId: "g1",
      words: ["广告", " 刷屏 ", "", "广告", "x".repeat(60)],
      actorId: "admin",
    });

    // 只有「广告」「刷屏」真的加进去了（trim + 去重，与指令层同一套规则）
    expect(result.added).toEqual(["广告", "刷屏"]);
    expect(result.keywords).toEqual(["刷屏", "广告"]);
    expect(result.skipped.map((item) => item.reason)).toEqual([
      "空词",
      "已存在",
      "超过 50 字",
    ]);
    expect(result.message).toContain("已添加 2 个");
    expect(h.configStore.get("g1").keywords).toEqual(["刷屏", "广告"]);
    const audit = h.auditLog
      .all()
      .find((row) => row.action === "admin_api:rule_keywords");
    expect(audit?.actorId).toBe("admin");
    expect(audit?.groupId).toBe("g1");
  });

  it("删词：不存在的词进 skipped（不静默成功）", async () => {
    const h = harness();
    await h.backend.addRuleKeywords({
      groupId: "g1",
      words: ["广告"],
      actorId: "admin",
    });

    const result = await h.backend.removeRuleKeywords({
      groupId: "g1",
      words: ["广告", "从没有过的词"],
      actorId: "admin",
    });

    expect(result.removed).toEqual(["广告"]);
    expect(result.keywords).toEqual([]);
    expect(result.skipped).toEqual([{ word: "从没有过的词", reason: "不存在" }]);
    expect(result.message).toContain("不存在");
  });

  it("恢复字段继承 / 整群重置：覆盖字段列表如实返回；门槛同 /rules", async () => {
    const h = harness();
    await h.backend.updateRule("g1", "keywords", "广告,刷屏", "admin");
    await h.backend.updateRule("g1", "warning", "请勿发广告", "admin");

    const fields = await h.backend.resetRuleFields({
      groupId: "g1",
      fields: ["keywords"],
      actorId: "admin",
    });

    expect(fields.scope).toBe("fields");
    expect(fields.fields).toEqual(["keywords"]);
    expect(fields.overriddenFields).not.toContain("keywords");
    expect(fields.overriddenFields).toContain("warningMessage");
    expect(h.configStore.get("g1").keywords).toEqual(
      h.configStore.default.keywords,
    );

    const all = await h.backend.resetRuleGroup({ groupId: "g1", actorId: "admin" });
    expect(all.scope).toBe("all");
    expect(all.overriddenFields).toEqual([]);
    expect(
      h.auditLog.all().filter((row) => row.action === "admin_api:rule_reset"),
    ).toHaveLength(2);
  });

  it("未知字段 / 没权限改全局规则都明确报错", async () => {
    const h = harness();

    await expect(
      h.backend.resetRuleFields({
        groupId: "g1",
        fields: ["noSuchField"],
        actorId: "admin",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
    // 全局规则只有平台超管能改（与指令层 canManageRules 同口径）
    await expect(
      h.backend.addRuleKeywords({
        groupId: "__default__",
        words: ["广告"],
        actorId: "admin",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
  });
});

describe("管理 API P2：别名表", () => {
  it("只有平台超管能改；写入后回整表", async () => {
    const h = harness();

    await expect(
      h.backend.setAlias({
        alias: "环工2214",
        target: "环境类2214",
        actorId: "op1",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);

    const saved = await h.backend.setAlias({
      alias: "环工2214",
      target: "环境类2214",
      actorId: "boss",
    });

    expect(saved.ok).toBe(true);
    expect(saved.aliases).toHaveLength(1);
    expect(saved.aliases[0]).toMatchObject({
      alias: "环工2214",
      target: "环境类2214",
    });
    expect(
      h.auditLog.all().some((row) => row.action === "admin_api:alias_set"),
    ).toBe(true);
  });

  it("删除：不存在时 ok=false 且如实说明（不静默成功）", async () => {
    const h = harness();
    await h.backend.setAlias({
      alias: "化生学院",
      target: "化学与生命科学学院",
      actorId: "boss",
    });

    const removed = await h.backend.removeAlias({
      alias: "化生学院",
      actorId: "boss",
    });
    expect(removed.ok).toBe(true);
    expect(removed.aliases).toEqual([]);

    const missing = await h.backend.removeAlias({
      alias: "化生学院",
      actorId: "boss",
    });
    expect(missing.ok).toBe(false);
    expect(missing.message).toContain("没有");
  });
});

describe("管理 API P2：活动创建与发布群绑定", () => {
  it("创建 = 草稿（不广播）；绑定 / 解绑走同一服务方法并写审计", async () => {
    const h = harness();

    const created = await h.backend.createActivity({
      groupId: "g1",
      title: "周三晚自习",
      actorId: "admin",
    });

    expect(created.activity.status).toBe("draft");
    expect(created.activity.title).toBe("周三晚自习");
    // 与指令层一致：创建活动**自动绑定创建群**（省掉一次手动绑定）
    expect(created.boundGroups.map((group) => group.officialId)).toEqual(["g1"]);
    expect(created.message).toContain("草稿");
    // 建的是草稿：还没往任何群发卡
    expect(h.api.sentMessages).toHaveLength(0);

    // 目标群不归自己管：不能把卡片发进别人的群
    await expect(
      h.backend.bindActivityGroup({
        code: created.activity.code,
        groupId: "g2",
        actorId: "admin",
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    h.permissions.grantGroupAdmin("g2", "admin");

    // 再绑一个发布群（活动创建群已自动绑定）
    const bound = await h.backend.bindActivityGroup({
      code: created.activity.code,
      groupId: "g2",
      actorId: "admin",
    });
    expect(bound.boundGroups.map((group) => group.officialId)).toEqual(["g1", "g2"]);
    expect(h.activity.listBoundGroups(created.activity.activityId)).toEqual([
      "g1",
      "g2",
    ]);
    // 重复绑定：如实说「已经绑过了」，不报错
    const again = await h.backend.bindActivityGroup({
      code: created.activity.code,
      groupId: "g2",
      actorId: "admin",
    });
    expect(again.message).toContain("已经绑定");

    const unbound = await h.backend.unbindActivityGroup({
      code: created.activity.code,
      groupId: "g2",
      actorId: "admin",
    });
    expect(unbound.boundGroups.map((group) => group.officialId)).toEqual(["g1"]);
    const unboundAgain = await h.backend.unbindActivityGroup({
      code: created.activity.code,
      groupId: "g2",
      actorId: "admin",
    });
    expect(unboundAgain.message).toContain("本来就没绑定");

    const actions = h.auditLog.all().map((row) => row.action);
    expect(actions).toContain("admin_api:activity_create");
    expect(actions).toContain("admin_api:activity_bind");
    expect(actions).toContain("admin_api:activity_unbind");
  });

  it("复制：新草稿 + 审计；分享：带回链接，QQ 没给时 424，没权限拒绝", async () => {
    let link: () => Promise<string> = async () => "https://qun.qq.com/x";
    const h = harness({ createActivityShareLink: () => link() });
    const { activity } = await h.backend.createActivity({
      groupId: "g1",
      title: "周例会",
      actorId: "admin",
    });
    const { code } = activity;

    const copied = await h.backend.copyActivity({ code, title: "下周例会", actorId: "admin" });
    expect(copied.activity).toMatchObject({ title: "下周例会", status: "draft" });
    expect(copied.activity.code).not.toBe(code);

    expect(await h.backend.shareActivity({ code, actorId: "admin" })).toMatchObject({
      code,
      url: "https://qun.qq.com/x",
    });
    link = async () => {
      throw new Error("boom");
    };
    await expect(h.backend.shareActivity({ code, actorId: "admin" })).rejects.toMatchObject({
      statusCode: 424,
    });
    for (const actorId of ["mod", "nobody"]) {
      await expect(h.backend.copyActivity({ code, actorId })).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(h.backend.shareActivity({ code, actorId })).rejects.toMatchObject({
        statusCode: 403,
      });
    }

    const actions = h.auditLog.all().map((row) => row.action);
    expect(actions).toContain("admin_api:activity_copy");
    expect(actions).toContain("admin_api:activity_share");
  });

  it("门槛：本群 130；活动不存在 → 404 语义", async () => {
    const h = harness();

    await expect(
      h.backend.createActivity({
        groupId: "g1",
        title: "x",
        actorId: "nobody",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
    await expect(
      h.backend.bindActivityGroup({
        code: "NOPE1",
        groupId: "g1",
        actorId: "admin",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
  });
});

describe("管理 API P2：改活动字段", () => {
  async function seedActivity(h: Harness): Promise<string> {
    const created = await h.backend.createActivity({
      groupId: "g1",
      title: "周三晚自习",
      actorId: "admin",
    });
    return created.activity.code;
  }

  it("改标题：落库 + 回执带「旧值 → 新值」+ 写审计 + 私信标记", async () => {
    const h = harness();
    const code = await seedActivity(h);

    const result = await h.backend.updateActivity({
      code,
      field: "标题",
      value: "周四晚自习",
      actorId: "admin",
    });

    expect(result.activity.title).toBe("周四晚自习");
    expect(result.fieldLabel).toBe("标题");
    expect(result.before).toBe("周三晚自习");
    expect(result.after).toBe("周四晚自习");
    expect(result.message).toContain("已更新");
    expect(h.activityEffects).toEqual(["notify:标题"]);
    const audit = h.auditLog
      .all()
      .find((row) => row.action === "admin_api:activity_update");
    expect(audit?.reason).toContain("周三晚自习 → 周四晚自习");
    expect(audit?.groupId).toBe("g1");
  });

  it("名额调小：走同一个解析层，并触发「活动已满」广播", async () => {
    const h = harness();
    const code = await seedActivity(h);

    const result = await h.backend.updateActivity({
      code,
      field: "capacity",
      value: "10",
      actorId: "admin",
    });

    expect(result.activity.capacity).toBe(10);
    expect(result.before).toBe("不限");
    expect(result.after).toBe("10");
    expect(h.activityEffects).toEqual([
      expect.stringContaining("announceFull:"),
      "notify:capacity",
    ]);
  });

  it("递补改自动：不私信当事人（与指令层一致的例外）", async () => {
    const h = harness();
    const code = await seedActivity(h);

    const result = await h.backend.updateActivity({
      code,
      field: "递补",
      value: "auto",
      actorId: "admin",
    });

    expect(result.after).toBe("自动递补");
    expect(h.activityEffects).toEqual([]);
  });

  it("值不合法 / 字段不认识：回 400 语义，不落库也不写审计", async () => {
    const h = harness();
    const code = await seedActivity(h);
    const auditsBefore = h.auditLog.all().length;

    await expect(
      h.backend.updateActivity({
        code,
        field: "capacity",
        value: "-3",
        actorId: "admin",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
    await expect(
      h.backend.updateActivity({
        code,
        field: "nope",
        value: "x",
        actorId: "admin",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
    await expect(
      h.backend.updateActivity({
        code,
        field: "title",
        value: "clear",
        actorId: "admin",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);

    const activity = h.activity.listAllActivities()[0];
    expect(activity?.title).toBe("周三晚自习");
    expect(activity?.capacity).toBeUndefined();
    expect(h.auditLog.all().length).toBe(auditsBefore);
  });

  it("门槛：本群 130（审核员不够）；活动不存在 → 404 语义", async () => {
    const h = harness();
    const code = await seedActivity(h);

    await expect(
      h.backend.updateActivity({
        code,
        field: "title",
        value: "别人改的",
        actorId: "mod",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
    await expect(
      h.backend.updateActivity({
        code: "NOPE1",
        field: "title",
        value: "x",
        actorId: "admin",
      }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
  });
});

describe("管理 API P2：申诉复核", () => {
  async function seedAppeal(h: Harness): Promise<string> {
    const recordId = await seedPunishment(h);
    const submitted = await h.appeals.submit({
      punishment: h.punishments.get(recordId)!,
      userId: "u1",
      reason: "冤枉",
    });
    return submitted.appeal.appealId;
  }

  it("通过 = 撤销处罚（逐项），申诉状态变 accepted，并写审计", async () => {
    const h = harness();
    const appealId = await seedAppeal(h);

    const result = await h.backend.decideAppeal({
      code: appealId,
      decision: "accepted",
      actorId: "mod",
    });

    expect(result.decision).toBe("accepted");
    expect(result.appeal.status).toBe("accepted");
    expect(result.message).toContain("解除");
    const punishment = h.punishments.get(
      h.appeals.get(appealId)!.punishmentId,
    );
    expect(punishment?.status).toBe("released");
    expect(
      h.auditLog.all().some((row) => row.action === "admin_api:appeal_accept"),
    ).toBe(true);
  });

  it("结论落定就返回，不等私信通知；停机前会等通知发完", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const steps: string[] = [];
    const h = harness({
      moderationNotifier: {
        notifyAppealDecision: async () => {
          await gate;
          steps.push("appellant");
          return { ok: true, detail: "" };
        },
        notifyAppealHandled: async () => {
          steps.push("reviewers");
        },
      } as unknown as ModerationNotifier,
    });
    const appealId = await seedAppeal(h);

    const result = await h.backend.decideAppeal({
      code: appealId,
      decision: "rejected",
      actorId: "mod",
    });
    expect(result.appeal.status).toBe("rejected");
    expect(steps).toEqual([]);

    release();
    await drainBackgroundTasks();
    expect(steps).toEqual(["appellant", "reviewers"]);
  });

  it("通过：官方解禁失败时报 409，申诉保持待处理", async () => {
    const h = harness();
    const appealId = await seedAppeal(h);
    h.api.muteGroupMember = async () => {
      throw new Error("no permission");
    };

    await expect(
      h.backend.decideAppeal({ code: appealId, decision: "accepted", actorId: "mod" }),
    ).rejects.toThrow("解除禁言失败");
    expect(h.appeals.get(appealId)?.status).toBe("pending");
  });

  it("驳回：备注默认「已驳回」，可自定义理由", async () => {
    const h = harness();
    const appealId = await seedAppeal(h);

    const result = await h.backend.decideAppeal({
      code: appealId,
      decision: "rejected",
      actorId: "mod",
      note: "证据充分，维持原处罚",
    });

    expect(result.decision).toBe("rejected");
    expect(result.appeal.status).toBe("rejected");
    expect(result.appeal.note).toContain("维持原处罚");
    expect(h.punishments.get(h.appeals.get(appealId)!.punishmentId)?.status).toBe(
      "active",
    );
  });

  it("重复处理 / 不存在 / 权限不足都明确报错", async () => {
    const h = harness();
    const appealId = await seedAppeal(h);
    await h.backend.decideAppeal({
      code: appealId,
      decision: "rejected",
      actorId: "mod",
    });

    await expect(
      h.backend.decideAppeal({ code: appealId, decision: "accepted", actorId: "mod" }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
    await expect(
      h.backend.decideAppeal({ code: "NOPE1", decision: "accepted", actorId: "mod" }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);

    const fresh = await seedAppeal(h);
    await expect(
      h.backend.decideAppeal({ code: fresh, decision: "accepted", actorId: "nobody" }),
    ).rejects.toBeInstanceOf(AdminApiRequestError);
  });
});
