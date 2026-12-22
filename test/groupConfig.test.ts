import { describe, expect, it } from "vitest";

import {
  DEFAULT_GROUP_ID,
  GroupConfigStore,
  PERSISTED_CONFIG_FIELDS,
} from "../src/modules/rules/groupConfig.js";

describe("GroupConfigStore", () => {
  function createStore(): GroupConfigStore {
    return new GroupConfigStore({
      groupId: "__default__",
      keywords: ["广告"],
      joinAuditEnabled: true,
      autoApproveJoin: false,
      rawMessageRetentionDays: 0,
    });
  }

  it("falls back to defaults", () => {
    const config = createStore().get("g1");
    expect(config.groupId).toBe("g1");
    expect(config.joinAuditEnabled).toBe(true);
    expect(config.autoApproveJoin).toBe(false);
    expect(config.keywords).toEqual(["广告"]);
  });

  it("inherits other fields when overriding one field", () => {
    const store = createStore();
    store.setOverride({ groupId: "g1", autoApproveJoin: true });
    const config = store.get("g1");
    expect(config.autoApproveJoin).toBe(true);
    expect(config.joinAuditEnabled).toBe(true);
    expect(config.keywords).toEqual(["广告"]);
  });

  it("overrides keywords per group", () => {
    const store = createStore();
    store.setOverride({ groupId: "g1", keywords: ["刷屏"] });
    expect(store.get("g1").keywords).toEqual(["刷屏"]);
    expect(store.get("g2").keywords).toEqual(["广告"]);
  });

  it("removes overrides", () => {
    const store = createStore();
    store.setOverride({ groupId: "g1", autoApproveJoin: true });
    store.removeOverride("g1");
    expect(store.get("g1").autoApproveJoin).toBe(false);
  });

  it("merges partial overrides instead of replacing them", () => {
    const store = createStore();
    store.setOverride({ groupId: "g1", keywords: ["刷屏"] });
    store.setOverride({ groupId: "g1", autoApproveJoin: true });

    const config = store.get("g1");
    expect(config.keywords).toEqual(["刷屏"]);
    expect(config.autoApproveJoin).toBe(true);
  });

  it("updates the global default config through the default group id", () => {
    const store = createStore();
    store.setOverride({ groupId: DEFAULT_GROUP_ID, keywords: ["全局词"] });
    store.setOverride({ groupId: DEFAULT_GROUP_ID, autoApproveJoin: true });

    expect(store.default.keywords).toEqual(["全局词"]);
    expect(store.default.autoApproveJoin).toBe(true);

    // 没有单独配置的群继承全局规则
    const inherited = store.get("g9");
    expect(inherited.keywords).toEqual(["全局词"]);
    expect(inherited.autoApproveJoin).toBe(true);

    // 单独配置过的群以自己的配置优先，未覆盖的字段仍继承全局
    store.setOverride({ groupId: "g1", keywords: ["本群词"] });
    expect(store.get("g1").keywords).toEqual(["本群词"]);
    expect(store.get("g1").autoApproveJoin).toBe(true);
  });

  it("persists every configuration field (no memory-only fields)", () => {
    const config = new GroupConfigStore({ groupId: DEFAULT_GROUP_ID }).default;
    const configFields = Object.keys(config).filter((key) => key !== "groupId");
    const persisted = PERSISTED_CONFIG_FIELDS as readonly string[];

    // 每个生效配置字段都必须能落库，否则重启后会被静默重置
    expect(configFields.filter((key) => !persisted.includes(key))).toEqual([]);
    // 反向：持久化清单里不能有已经不存在的字段
    expect(persisted.filter((key) => !configFields.includes(key))).toEqual([]);
    expect(new Set(PERSISTED_CONFIG_FIELDS).size).toBe(
      PERSISTED_CONFIG_FIELDS.length,
    );
  });

  it("keeps the global config out of listOverrides and can reset it", () => {
    const store = createStore();
    store.setOverride({ groupId: DEFAULT_GROUP_ID, keywords: ["全局词"] });
    store.setOverride({ groupId: "g1", autoApproveJoin: true });

    expect(store.listOverrides().map((item) => item.groupId)).toEqual(["g1"]);

    store.removeOverride(DEFAULT_GROUP_ID);

    expect(store.default.keywords).toEqual(["广告"]);
    expect(store.default.autoApproveJoin).toBe(false);
    // 单群覆盖不受影响
    expect(store.get("g1").autoApproveJoin).toBe(true);
  });

  it("reports the explicitly overridden fields per group", () => {
    const store = createStore();
    expect(store.overriddenFields("g1").size).toBe(0);

    store.setOverride({ groupId: "g1", autoApproveJoin: true });
    store.setOverride({ groupId: "g1", keywords: ["刷屏"] });
    expect([...store.overriddenFields("g1")].sort()).toEqual([
      "autoApproveJoin",
      "keywords",
    ]);
    // 其它群不受影响
    expect(store.overriddenFields("g2").size).toBe(0);
  });

  it("clears a single field back to inherited value", () => {
    const store = createStore();
    store.setOverride({ groupId: "g1", autoApproveJoin: true, keywords: ["刷屏"] });

    store.clearFields("g1", ["autoApproveJoin"]);

    const config = store.get("g1");
    // 该字段回落全局（autoApproveJoin 默认 false）
    expect(config.autoApproveJoin).toBe(false);
    // 其它字段的覆盖保持不变
    expect(config.keywords).toEqual(["刷屏"]);
    expect([...store.overriddenFields("g1")]).toEqual(["keywords"]);
  });

  it("clears extended (KV) fields back to inherited value", () => {
    const store = createStore();
    store.setOverride({
      groupId: "g1",
      punishActions: { warn: true, recall: true, mute: false, kick: false, blacklist: false },
      denyColleges: ["某学院"],
    });

    store.clearFields("g1", ["punishActions", "denyColleges"]);

    expect(store.get("g1").punishActions.recall).toBe(false);
    expect(store.get("g1").denyColleges).toEqual([]);
    expect(store.overriddenFields("g1").size).toBe(0);
  });

  it("falls a cleared global field back to the builtin default", () => {
    const store = new GroupConfigStore({
      groupId: DEFAULT_GROUP_ID,
      keywords: ["广告"],
      warningMessage: "种子文案",
    });
    store.setOverride({ groupId: DEFAULT_GROUP_ID, warningMessage: "全局文案" });
    store.setOverride({ groupId: DEFAULT_GROUP_ID, autoApproveJoin: true });
    expect(store.default.warningMessage).toBe("全局文案");

    store.clearFields(DEFAULT_GROUP_ID, ["warningMessage"]);

    // 全局清字段 → 回落种子默认，不影响其它全局覆盖
    expect(store.default.warningMessage).toBe("种子文案");
    expect(store.default.autoApproveJoin).toBe(true);
    // 种子里的显式项仍是「显式」（只是回落到了种子）；被清掉的字段不再算覆盖；
    // **别的显式覆盖不受影响**（autoApproveJoin 还配着，重启后也算覆盖 —— ADR-0072）
    expect([...store.overriddenFields(DEFAULT_GROUP_ID)].sort()).toEqual([
      "autoApproveJoin",
      "keywords",
    ]);
    // 未覆盖的群继续继承全局
    expect(store.get("g9").warningMessage).toBe("种子文案");
  });

  it("falls cleared global KV fields back without a restart", () => {
    const store = new GroupConfigStore({ groupId: DEFAULT_GROUP_ID });
    const before = store.default;
    store.setOverride({
      groupId: DEFAULT_GROUP_ID,
      welcomeEnabled: true,
      regexRules: ["加.*群"],
      denyYears: ["22"],
      autoApproveJoin: true,
    });

    store.clearFields(DEFAULT_GROUP_ID, ["welcomeEnabled", "regexRules", "denyYears"]);

    expect(store.default).toEqual({ ...before, autoApproveJoin: true });
    expect(store.get("g9").regexRules).toEqual([]);
  });

  it("summarizes per-group overrides for the coverage card", () => {
    const store = createStore();
    store.setOverride({ groupId: "g2", autoApproveJoin: true });
    store.setOverride({ groupId: "g1", keywords: ["刷屏"] });
    store.setOverride({ groupId: DEFAULT_GROUP_ID, warningMessage: "全局" });

    const summaries = store.listOverrideSummaries();
    expect(summaries.map((item) => item.groupId)).toEqual(["g1", "g2"]);
    expect(summaries[0]?.fields).toEqual(["keywords"]);
    expect(summaries[1]?.fields).toEqual(["autoApproveJoin"]);
  });

  it("clears roster list fields back to inherited value", () => {
    const store = createStore();
    store.setOverride({
      groupId: "g1",
      allowColleges: ["化学与生命科学学院"],
      allowYears: ["22"],
    });

    expect(store.get("g1").allowColleges).toEqual(["化学与生命科学学院"]);
    store.clearFields("g1", ["allowColleges"]);

    expect(store.get("g1").allowColleges).toEqual([]);
    expect(store.get("g1").allowYears).toEqual(["22"]);
    expect([...store.overriddenFields("g1")]).toEqual(["allowYears"]);
  });
});
