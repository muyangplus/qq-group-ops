import { describe, expect, it, beforeEach } from "vitest";

import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { JoinDecisionMode, KeywordPunish } from "../src/kernel/enums.js";
import { AdminCommandService } from "../src/app/adminCommands.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import {
  DEFAULT_GROUP_ID,
  GroupConfigStore,
} from "../src/modules/rules/groupConfig.js";
import { IdentityMapService } from "../src/modules/identity/identityMap.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../src/modules/join/joinAuditSync.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import {
  FakeGroupConfigRepository,
  FakeGroupSettingsRepository,
} from "./helpers/fakeGroupConfigRepositories.js";

/**
 * 「规则配置全部入库持久化」的回归保护。
 *
 * 通过 `/rules set` 走完整命令层，写入 fake 仓储后**重新装配一个 store**，
 * 模拟进程重启后从数据库恢复；任何只在内存里生效的字段都会在这里暴露。
 */
describe("rule configuration persistence", () => {
  let configRepo: FakeGroupConfigRepository;
  let settingsRepo: FakeGroupSettingsRepository;
  let configStore: GroupConfigStore;
  let service: AdminCommandService;
  let identityMap: IdentityMapService;

  beforeEach(() => {
    configRepo = new FakeGroupConfigRepository();
    settingsRepo = new FakeGroupSettingsRepository();
    configStore = new GroupConfigStore(
      { groupId: DEFAULT_GROUP_ID },
      configRepo,
      undefined,
      settingsRepo,
    );
    const auditLog = new AuditLogStore();
    const permissions = new PermissionService({
      superAdminIds: new Set(["root"]),
      groupAdminIds: new Map([["g1", new Set(["admin"])]]),
    });
    const joinAudit = new JoinAuditService(auditLog);
    const api = new FakeQQOfficialAPI();
    identityMap = new IdentityMapService();
    identityMap.bindUser("root", "10001");
    identityMap.bindUser("admin", "10002");
    identityMap.bindGroup("g1", "654321");
    service = new AdminCommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval: new JoinApprovalService(api, joinAudit, configStore),
      joinSync: new JoinRequestSyncService(api, joinAudit, { minIntervalMs: 0 }),
      auditLog,
      identityMap,
    });
  });

  /** 与生产一致：重新装配 store 并从仓储恢复。 */
  async function reload(): Promise<GroupConfigStore> {
    await configStore.flush();
    const reloaded = new GroupConfigStore(
      { groupId: DEFAULT_GROUP_ID },
      configRepo,
      undefined,
      settingsRepo,
    );
    await reloaded.load();
    return reloaded;
  }

  it("persists every /rules set field and restores it after reload", async () => {
    const settings: Array<[string, string]> = [
      ["keywords", "广告,刷屏"],
      ["warning", "请勿违规"],
      ["muteDuration", "120"],
      ["wordFilter", "off"],
      ["joinAudit", "off"],
      ["autoApprove", "on"],
      ["export", "on"],
      ["enabled", "off"],
      ["punish", "警告,撤回,踢出,拉黑"],
      ["joinDecision", "reject_on_mismatch"],
      ["joinRequireClass", "on"],
      ["joinRequireName", "on"],
      ["joinAnswerPattern", "^材化\\d{4}$"],
      ["joinReviewOpinion", "off"],
      ["notifyAutoApproved", "on"],
    ];

    for (const [field, value] of settings) {
      const result = await service.handle(
        "g1",
        "admin",
        `/rules set ${field} ${value}`,
      );
      expect(result.ok, `${field} -> ${result.text}`).toBe(true);
    }

    const reloaded = await reload();
    const config = reloaded.get("g1");
    expect(config.keywords).toEqual(["刷屏", "广告"]);
    expect(config.warningMessage).toBe("请勿违规");
    expect(config.muteDurationSeconds).toBe(120);
    expect(config.wordFilterEnabled).toBe(false);
    expect(config.joinAuditEnabled).toBe(false);
    expect(config.autoApproveJoin).toBe(true);
    expect(config.exportEnabled).toBe(true);
    expect(config.enabled).toBe(false);
    expect(config.punishActions).toEqual({
      warn: true,
      recall: true,
      mute: false,
      kick: true,
      blacklist: true,
    });
    expect(config.joinDecision).toBe(JoinDecisionMode.RejectOnMismatch);
    expect(config.joinRequireClass).toBe(true);
    expect(config.joinRequireName).toBe(true);
    expect(config.joinAnswerPattern).toBe("^材化\\d{4}$");
    expect(config.joinReviewOpinion).toBe(false);
    expect(config.notifyAutoApproved).toBe(true);
  });

  it("persists global rules and keeps per-field inheritance after reload", async () => {
    const globals: Array<[string, string]> = [
      ["keywords", "全局词"],
      ["punish", "警告,禁言"],
      ["joinDecision", "approve_on_match"],
      ["joinRequireClass", "on"],
    ];
    for (const [field, value] of globals) {
      const result = await service.handle(
        undefined,
        "root",
        `/rules set all ${field} ${value}`,
      );
      expect(result.ok, `${field} -> ${result.text}`).toBe(true);
    }

    const reloaded = await reload();
    expect(reloaded.default.keywords).toEqual(["全局词"]);
    expect(reloaded.default.punishActions.mute).toBe(true);
    expect(reloaded.default.punishActions.warn).toBe(true);
    expect(reloaded.default.joinDecision).toBe(JoinDecisionMode.ApproveOnMatch);
    expect(reloaded.default.joinRequireClass).toBe(true);
    // 未单独配置的群继承全局
    expect(reloaded.get("brand-new").punishActions.mute).toBe(true);
    expect(reloaded.get("brand-new").joinRequireClass).toBe(true);
  });

  it("restores a group whose only configuration is extended settings", async () => {
    const result = await service.handle("g1", "admin", "/rules set punish 警告,撤回");
    expect(result.ok).toBe(true);

    // 只改扩展字段时不会写 group_configs 行
    expect(configRepo.overrides.has("g1")).toBe(false);
    expect(settingsRepo.rows.size).toBeGreaterThan(0);

    const reloaded = await reload();
    expect(reloaded.listOverrides().map((item) => item.groupId)).toEqual(["g1"]);
    expect(reloaded.get("g1").punishActions.recall).toBe(true);
    // 其他字段仍继承默认值
    expect(reloaded.get("g1").wordFilterEnabled).toBe(true);
  });

  it("clears both tables when a group override is removed", async () => {
    await service.handle("g1", "admin", "/rules set keywords 广告");
    await service.handle("g1", "admin", "/rules set punish 警告,撤回");
    await configStore.flush();

    configStore.removeOverride("g1");
    const reloaded = await reload();

    expect(reloaded.listOverrides()).toEqual([]);
    expect(reloaded.get("g1").punishActions.recall).toBe(false);
    expect(reloaded.get("g1").keywords).toEqual([]);
    expect(configRepo.overrides.has("g1")).toBe(false);
    expect(settingsRepo.rows.size).toBe(0);
  });

  it("rejects unknown fields instead of silently dropping them", async () => {
    const result = await service.handle(
      "g1",
      "admin",
      "/rules set totally-unknown-value 1",
    );
    expect(result.ok).toBe(false);
    expect(result.text).toContain("未知字段");
    expect(settingsRepo.rows.size).toBe(0);
    expect(configRepo.overrides.size).toBe(0);
  });

  it("clears a single column and a KV row, then falls back after reload", async () => {
    await service.handle("g1", "admin", "/rules set autoApprove on");
    await service.handle("g1", "admin", "/rules set punish 警告,撤回");
    await service.handle("g1", "admin", "/rules set wordFilter off");
    await configStore.flush();

    // 清一个 SQL 列 + 一个 KV 行，另一个 SQL 列保持覆盖
    configStore.clearFields("g1", ["autoApproveJoin", "punishActions"]);
    const reloaded = await reload();

    const config = reloaded.get("g1");
    // 被清的字段回落继承（默认 false / false）
    expect(config.autoApproveJoin).toBe(false);
    expect(config.punishActions.recall).toBe(false);
    // 没被清的覆盖保持
    expect(config.wordFilterEnabled).toBe(false);
    expect([...reloaded.overriddenFields("g1")]).toEqual(["wordFilterEnabled"]);
    // 覆盖率总览只列剩下的字段
    expect(reloaded.listOverrideSummaries()).toEqual([
      { groupId: "g1", fields: ["wordFilterEnabled"] },
    ]);
  });

  it("adds and deletes keywords one by one, then reloads", async () => {
    await service.handle("g1", "admin", "/rules add keyword 广告");
    await service.handle("g1", "admin", "/rules add keyword 刷屏");

    const first = await reload();
    expect(first.get("g1").keywords).toEqual(["刷屏", "广告"]);

    await service.handle("g1", "admin", "/rules del keyword 广告");
    const second = await reload();
    expect(second.get("g1").keywords).toEqual(["刷屏"]);
  });

  it("falls a cleared global field back to the seed default after reload", async () => {
    await service.handle(undefined, "root", "/rules set all warning 全局文案");
    await service.handle(undefined, "root", "/rules set all autoApprove on");
    await configStore.flush();

    configStore.clearFields("__default__", ["warningMessage"]);
    const reloaded = await reload();

    // warningMessage 回落种子默认；autoApproveJoin 的全局覆盖保留
    expect(reloaded.default.warningMessage).toBe(
      "请遵守群规，不要发送违规内容。",
    );
    expect(reloaded.default.autoApproveJoin).toBe(true);
    expect(reloaded.get("brand-new").warningMessage).toBe(
      "请遵守群规，不要发送违规内容。",
    );
  });
});
