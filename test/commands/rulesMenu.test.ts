import { clearKeywordsCard } from "../../src/modules/rules/ruleCommands.js";
import { delKeywordCard } from "../../src/modules/rules/ruleCommands.js";
import { keywordListCard } from "../../src/modules/rules/ruleCommands.js";
import { punishToggleCard } from "../../src/modules/rules/ruleCommands.js";
import { resetAllRulesCard } from "../../src/modules/rules/ruleCommands.js";
import { resetRulePageCard } from "../../src/modules/rules/ruleCommands.js";
import { rosterToggleCard } from "../../src/modules/rules/ruleCommands.js";
import { ruleOverridesCard } from "../../src/modules/rules/ruleCommands.js";
import { rulesCard } from "../../src/modules/rules/ruleCommands.js";
import { rulesPanelCard } from "../../src/modules/rules/ruleCommands.js";
import { toggleRulesCard } from "../../src/modules/rules/ruleCommands.js";
import { FakeQQOfficialAPI } from "../../src/infra/qq/fakeQqOfficial.js";
import { CommandService } from "../../src/app/commandService.js";
import { AuditLogStore } from "../../src/modules/audit/audit.js";
import { GroupConfigStore } from "../../src/modules/rules/groupConfig.js";
import { IdentityMapService } from "../../src/modules/identity/identityMap.js";
import { JoinApprovalService } from "../../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../../src/modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../../src/modules/join/joinAuditSync.js";
import { MemberRoster } from "../../src/modules/profile/memberRoster.js";
import { PermissionService } from "../../src/modules/permissions/permissions.js";
import { RichMessageSender } from "../../src/bot/richMessages.js";
import {
  describe,
  expect,
  it,
  beforeEach,
} from "vitest";

/**
 * 规则菜单重构（§C）：子卡与卡片标准
 */

describe("rule menu refactor (§C)", async () => {
  let auditLog: AuditLogStore;
  let joinAudit: JoinAuditService;
  let configStore: GroupConfigStore;
  let identityMap: IdentityMapService;
  let permissions: PermissionService;
  let api: FakeQQOfficialAPI;
  let service: CommandService;
  let roster: MemberRoster;

  function buttonsOf(card: { rich?: { keyboard?: { content: { rows: Array<{ buttons: Array<{ id: string; label: string; action: { type: number; data: string } }> }> } } } }): Array<{ id: string; label: string; action: { type: number; data: string } }> {
    return (card.rich?.keyboard?.content.rows ?? []).flatMap(
      (row) => row.buttons,
    );
  }

  /** 所有示例卡片都必须满足卡片标准（≤5 行、每行 ≤12 字、单按钮 ≤10 字）。 */
  function expectWithinCardLimits(
    card: { rich?: { keyboard?: { content: { rows: Array<{ buttons: Array<{ label: string }> }> } } } },
    label: string,
  ): void {
    const rows = card.rich?.keyboard?.content.rows ?? [];
    expect(rows.length, label).toBeLessThanOrEqual(5);
    for (const row of rows) {
      const width = row.buttons.reduce((sum, button) => sum + button.label.length, 0);
      expect(width, `${label} row`).toBeLessThanOrEqual(12);
      for (const button of row.buttons) {
        expect(button.label.length, `${label} ${button.label}`).toBeLessThanOrEqual(10);
      }
    }
  }

  beforeEach(() => {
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
    identityMap = new IdentityMapService();
    identityMap.bindUser("member", "10001");
    identityMap.bindUser("mod", "10002");
    identityMap.bindUser("admin", "10003");
    identityMap.bindUser("root", "10004");
    identityMap.bindGroup("g1", "654321");
    roster = MemberRoster.fromIndex({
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
    service = new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval: new JoinApprovalService(api, joinAudit, configStore),
      joinSync: new JoinRequestSyncService(api, joinAudit, { minIntervalMs: 0 }),
      auditLog,
      identityMap,
      activityRoster: roster,
      richMessages: new RichMessageSender(api),
    });
  });

  it("never prints keyword words in cards; the list goes out as a private message", async () => {
    // 真机踩过：群规则卡片把违规词列在正文/按钮里 → 400「消息内容违规」，整张卡发不出去
    const panel = rulesPanelCard(service.context, "keyword", "g1", "admin");
    expect(panel.rich.markdown).toContain("共 1 条");
    expect(panel.rich.markdown).not.toContain("广告");
    const buttons = JSON.stringify(buttonsOf(panel));
    expect(buttons).not.toContain("广告");
    expect(buttons).toContain("删 #1");
    expect(buttons).toContain("cb:rules:keywords:g1:1");

    // 「看词表」→ 完整词表走私信；群内只回一张不带词的确认卡
    const sent = await keywordListCard(service.context, "g1", "admin", 1, "g1");
    expect(sent.ok).toBe(true);
    expect(sent.rich.markdown).not.toContain("广告");
    expect(api.sentPrivateMessages.at(-1)?.markdown).toContain("1. 广告");
  });

  it("shows current state on switch labels and toggles back to the same panel", async () => {
    const panel = rulesPanelCard(service.context, "toggle", "g1", "admin");
    const buttons = buttonsOf(panel);
    // 当前 = 开 → 标签显示「开」，点击后回包切换
    expect(buttons.find((button) => button.id === "wordFilterEnabled")?.label).toBe(
      "过滤 开",
    );
    expect(
      buttons.find((button) => button.id === "wordFilterEnabled")?.action,
    ).toMatchObject({
      type: 1,
      data: "cb:rules:toggle:g1:wordFilterEnabled:off:toggle",
    });
    expect(panel.rich.markdown).toContain("过滤：开（继承全局）");
    // 点击 → 更新为关，并回到同一张子卡
    const toggled = await toggleRulesCard(service.context, "g1",
      "wordFilterEnabled",
      "off",
      "admin",
      "toggle",
      "g1",
    );
    expect(toggled.ok).toBe(true);
    expect(configStore.get("g1").wordFilterEnabled).toBe(false);
    expect(toggled.rich.markdown).toContain("已更新：关键词过滤 → 关");
    expect(buttonsOf(toggled).find((button) => button.id === "wordFilterEnabled")?.label).toBe(
      "过滤 关",
    );
  });

  it("toggles rules for a group that is not bound to any 群号", async () => {
    // 真机踩过：回调里本来就带着群 id，代码却又按「私信指令」口径去反查 `#短码/绑定群号`——
    // 群没绑定过时反查失败，于是点了开关却回「私信中设置规则需要提供已绑定的群号」，
    // 且卡片已经写死「已更新」，看起来自相矛盾。
    const result = await toggleRulesCard(service.context, "g2",
      "wordFilterEnabled",
      "off",
      "root",
      "toggle",
      "g2",
    );

    expect(result.ok).toBe(true);
    expect(configStore.get("g2").wordFilterEnabled).toBe(false);
    expect(result.rich.markdown).toContain("已更新：关键词过滤 → 关");
    expect(result.rich.markdown).not.toContain("私信中设置规则");
  });

  it("keeps the same menu and never claims「已更新」when the change fails", async () => {
    const failed = await toggleRulesCard(service.context, "g1",
      "joinDecision",
      "乱填的值",
      "admin",
      "decision",
      "g1",
    );

    expect(failed.ok).toBe(false);
    expect(failed.rich.markdown).toContain("未修改：");
    expect(failed.rich.markdown).not.toContain("已更新");
    // 失败也回同一张子卡：当前状态与可点的选项都还在
    expect(
      buttonsOf(failed).some((button) => button.id === "decision-match"),
    ).toBe(true);
  });

  it("keeps the global rules panel behind the super admin check", async () => {
    const defaultOn = configStore.get("g2").wordFilterEnabled;
    expect(defaultOn).toBe(true);

    const denied = await toggleRulesCard(service.context, "__default__",
      "wordFilterEnabled",
      "off",
      "admin",
      "toggle",
      "g1",
    );
    expect(denied.ok).toBe(false);
    expect(denied.rich.markdown).not.toContain("已更新");
    expect(configStore.get("g2").wordFilterEnabled).toBe(true);

    const updated = await toggleRulesCard(service.context, "__default__",
      "wordFilterEnabled",
      "off",
      "root",
      "toggle",
      "g1",
    );
    expect(updated.ok).toBe(true);
    // 全局默认关掉后，没有单群覆盖的群跟着生效
    expect(configStore.get("g2").wordFilterEnabled).toBe(false);
  });

  it("toggles the multi-select punish actions from the card", () => {
    const panel = rulesPanelCard(service.context, "punish", "g1", "admin");
    const buttons = buttonsOf(panel);
    const labels = buttons.map((button) => button.label);
    expect(labels).toContain("警告 开");
    expect(labels).toContain("撤回 关");
    expect(labels).toContain("禁言 关");
    expect(labels).toContain("踢出 关");
    expect(labels).toContain("拉黑 关");
    expect(buttons.find((button) => button.id === "punish-mute")?.action).toMatchObject({
      type: 1,
      data: "cb:rules:punishToggle:g1:mute",
    });
    expectWithinCardLimits(panel);

    // 点「禁言」→ 开；再点「撤回」→ 开（多选互不影响）
    const muted = punishToggleCard(service.context, "g1", "mute", "admin");
    expect(configStore.get("g1").punishActions.mute).toBe(true);
    expect(muted.rich.markdown).toContain("禁言");
    punishToggleCard(service.context, "g1", "recall", "admin");
    expect(configStore.get("g1").punishActions).toEqual({
      warn: true,
      recall: true,
      mute: true,
      kick: false,
      blacklist: false,
    });

    // 再点一次「禁言」→ 关，其他动作不受影响
    const unmuted = punishToggleCard(service.context, "g1", "mute", "admin");
    expect(configStore.get("g1").punishActions.mute).toBe(false);
    expect(unmuted.rich.markdown).toContain("撤回");

    // 普通成员点不动
    const denied = punishToggleCard(service.context, "g1", "kick", "member");
    expect(denied.ok).toBe(false);
    expect(configStore.get("g1").punishActions.kick).toBe(false);
  });

  it("shows the override state in the overview and resets one page", async () => {
    configStore.setOverride({ groupId: "g1", wordFilterEnabled: false, keywords: ["刷屏"] });

    const overview = rulesCard(service.context, "g1", "admin", ["rules"]);
    expect(overview.rich.markdown).toContain("**本群覆盖**：关键词、关键词过滤");

    const panel = rulesPanelCard(service.context, "toggle", "g1", "admin");
    expect(panel.rich.markdown).toContain("过滤：关（本群覆盖）");
    const restore = buttonsOf(panel).find((button) => button.id === "reset-toggle");
    expect(restore?.action).toMatchObject({
      type: 1,
      data: "cb:rules:resetPage:g1:toggle:wordFilterEnabled,joinAuditEnabled,exportEnabled:1:allow",
    });
    expect(restore?.action.type).toBe(1);

    const reset = resetRulePageCard(service.context, "g1",
      "toggle",
      "wordFilterEnabled,joinAuditEnabled,exportEnabled",
      "admin",
    );
    expect(reset.ok).toBe(true);
    expect(configStore.get("g1").wordFilterEnabled).toBe(true);
    // 关键词的覆盖不受影响
    expect(configStore.get("g1").keywords).toEqual(["刷屏"]);
    expect(reset.rich.markdown).toContain("已恢复本页继承");
  });

  it("「恢复本页继承」也会恢复要求班级和要求姓名", async () => {
    configStore.setOverride({ groupId: "g1", joinRequireClass: false, joinRequireName: false });
    const restore = buttonsOf(
      rulesPanelCard(service.context, "decision", "g1", "admin"),
    ).find((button) => button.id === "reset-decision");
    const [, , , , panel, fields] = String(restore?.action.data).split(":");
    resetRulePageCard(service.context, "g1", String(panel), String(fields), "admin");
    expect(configStore.overriddenFields("g1").size).toBe(0);
  });

  it("删除关键词的序号不是数字时不删任何东西", async () => {
    const result = delKeywordCard(service.context, "g1", Number.NaN, 1, "admin", "g1");
    expect(result.ok).toBe(false);
    expect(configStore.get("g1").keywords).toEqual(["广告"]);
  });

  it("私信里 `/rules keyword <群号>` 打开那个群，规则名是内置属性名时不出错", async () => {
    const card = await service.handle(undefined, "admin", "/rules keyword 654321");
    expect(card.text).toContain("关键词");
    expect(card.text).toContain("1 条");
    const odd = await service.handle("g1", "admin", "/rules set constructor 1");
    expect(odd.ok).toBe(false);
  });

  it("resets every override from the overview", async () => {
    configStore.setOverride({ groupId: "g1", wordFilterEnabled: false, keywords: ["刷屏"] });

    const result = resetAllRulesCard(service.context, "g1", "admin", "g1");
    expect(result.ok).toBe(true);
    expect(configStore.get("g1").wordFilterEnabled).toBe(true);
    expect(configStore.get("g1").keywords).toEqual(["广告"]);
    expect(configStore.overriddenFields("g1").size).toBe(0);
    expect(result.rich.markdown).toContain("已恢复全部继承");
  });

  it("adds and deletes keywords one by one with pagination", async () => {
    await service.handle("g1", "admin", "/rules add keyword 刷屏");
    await service.handle("g1", "admin", "/rules add keyword 代刷");
    await service.handle("g1", "admin", "/rules add keyword 外挂");

    // 默认有 1 个继承关键词；新增 3 个 → 共 4 条，每页 3 条 → 2 页
    const first = rulesPanelCard(service.context, "keyword", "g1", "admin");
    const firstButtons = buttonsOf(first);
    expect(first.rich.markdown).toContain("4 条 · 第 1 / 2 页");
    expect(firstButtons.filter((button) => button.id.startsWith("del-"))).toHaveLength(3);
    expect(firstButtons.find((button) => button.id === "next")?.action).toMatchObject({
      type: 1,
      data: "cb:rules:panelPage:g1:keyword:2",
    });

    const second = rulesPanelCard(service.context, "keyword", "g1", "admin", undefined, 2);
    expect(second.rich.markdown).toContain("第 2 / 2 页");
    expect(buttonsOf(second).some((button) => button.id === "prev")).toBe(true);

    // 删掉第 1 页第一条 → 回本页
    const deleted = delKeywordCard(service.context, "g1", 0, 1, "admin", "g1");
    expect(deleted.ok).toBe(true);
    expect(deleted.rich.markdown).toContain("已删除第 1 条关键词");
    // 按字典序第一条是「代刷」：群里的回执不能带原词
    expect(configStore.get("g1").keywords).not.toContain("代刷");
    expect(deleted.rich.markdown).not.toContain("代刷");
    expect(configStore.get("g1").keywords).toHaveLength(3);

    // 越权删除被拒
    const denied = delKeywordCard(service.context, "g1", 0, 1, "mod", "g1");
    expect(denied.ok).toBe(false);
    expect(denied.rich.markdown).toContain("权限不足");

    // 清空关键词
    const cleared = clearKeywordsCard(service.context, "g1", "admin", "g1");
    expect(cleared.ok).toBe(true);
    expect(configStore.get("g1").keywords).toEqual([]);
    expect(cleared.rich.markdown).toContain("已清空关键词");
  });

  it("rejects duplicate or oversized keywords and missing deletes", async () => {
    const duplicate = await service.handle("g1", "admin", "/rules add keyword 广告");
    expect(duplicate.ok).toBe(false);
    expect(duplicate.text).toContain("已存在");

    const missing = await service.handle("g1", "admin", "/rules del keyword 不存在");
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain("不存在");

    const oversized = await service.handle(
      "g1",
      "admin",
      `/rules add keyword ${"长".repeat(60)}`,
    );
    expect(oversized.ok).toBe(false);
    expect(oversized.text).toContain("50");

    // 权限同 /rules set
    const denied = await service.handle("g1", "mod", "/rules add keyword 新词");
    expect(denied.ok).toBe(false);
    expect(denied.text).toContain("权限不足");
  });

  it("picks colleges and years from the roster with allow/deny modes", async () => {
    const panel = rulesPanelCard(service.context, "roster", "g1", "admin");
    const buttons = buttonsOf(panel);
    const college = buttons.find(
      (button) => button.id === "college-化学与生命科学学院",
    );
    expect(college?.label).toBe("化学与生命科学学院");
    expect(college?.action).toMatchObject({
      type: 1,
      data: "cb:rules:rosterToggle:g1:allowColleges:allow:化学与生命科学学院:1",
    });

    // 白/黑名单模式切换走 panelPage（不能走字段设置回调）
    const denyMode = buttons.find((button) => button.id === "roster-deny");
    expect(denyMode?.action).toMatchObject({
      type: 1,
      data: "cb:rules:panelPage:g1:roster:1:deny",
    });
    const denyPanel = rulesPanelCard(service.context, "roster", "g1", "admin", undefined, 1, "deny");
    expect(denyPanel.rich.markdown).toContain("黑名单（禁止）");

    // 点选学院 → 进入白名单覆盖
    const toggled = rosterToggleCard(service.context, "g1",
      "allowColleges",
      "allow",
      "化学与生命科学学院",
      "admin",
      "g1",
    );
    expect(toggled.ok).toBe(true);
    expect(configStore.get("g1").allowColleges).toEqual(["化学与生命科学学院"]);

    // 点选年级
    const year = rosterToggleCard(service.context, "g1", "allowYears", "allow", "22", "admin", "g1");
    expect(year.ok).toBe(true);
    expect(configStore.get("g1").allowYears).toEqual(["22"]);

    // 黑名单模式：切换后再点一次取消选中
    const denied = rosterToggleCard(service.context, "g1",
      "allowColleges",
      "allow",
      "化学与生命科学学院",
      "admin",
      "g1",
    );
    expect(denied.ok).toBe(true);
    expect(configStore.get("g1").allowColleges).toEqual([]);

    // 普通成员被拒
    const rejected = rosterToggleCard(service.context, "g1", "allowYears", "allow", "23", "member");
    expect(rejected.ok).toBe(false);
    expect(rejected.rich.markdown).toContain("权限不足");
  });

  it("keeps the roster card sendable with every year selected and many colleges", () => {
    const colleges = ["甲学院", "乙学院", "丙学院", "丁学院", "戊学院"];
    service.context.helpers.roster = () =>
      MemberRoster.fromIndex({
        classes: colleges.map((_name, index) => `班${index}`),
        majors: [],
        classInfo: Object.fromEntries(
          colleges.map((college, index) => [
            `班${index}`,
            { major: "", college, year: "2022" },
          ]),
        ),
      });
    // 按按钮自己的回调逐个点选：后点的不能冲掉先点的
    const click = (id: string, page = 1) => {
      const panel = rulesPanelCard(service.context, "roster", "g1", "admin", undefined, page, "deny");
      expectWithinCardLimits(panel, id);
      const data = String(buttonsOf(panel).find((button) => button.id === id)?.action.data);
      const [, , action, group, field, mode, value, target] = data.split(":");
      expect(action).toBe("rosterToggle");
      const result = rosterToggleCard(
        service.context,
        group!,
        field!,
        mode as "deny",
        value!,
        "admin",
        "g1",
        Number(target),
      );
      expectWithinCardLimits(result, id);
      return result;
    };
    const years = ["22", "23", "24", "25", "26"];
    for (const year of years) {
      click(`year-${year}`);
    }
    expect(configStore.get("g1").denyYears).toEqual(years);
    expect(configStore.get("g1").allowYears).toEqual([]);

    // 再点一次取消；中间页同时有上一页 / 下一页，点完仍停在黑名单第 2 页
    const middle = click("year-22", 2);
    expect(configStore.get("g1").denyYears).toEqual(years.slice(1));
    expect(middle.rich.markdown).toContain("黑名单（禁止）");
    expect(middle.rich.markdown).toContain("第 2 / 3 页");
    expect(middle.rich.markdown).toContain("禁止年级：23、24、25、26");
  });

  it("renders the global rules card with the same subcards and a coverage overview", async () => {
    configStore.setOverride({ groupId: "g1", wordFilterEnabled: false });
    configStore.setOverride({ groupId: "g2", keywords: ["刷屏"] });

    const global = await service.handle("g1", "root", "/rules all");
    expect(global.ok).toBe(true);
    const buttons = buttonsOf(global);
    expect(
      buttons.find((button) => button.id === "panel-toggle")?.action,
    ).toMatchObject({
      type: 1,
      data: "cb:rules:panel:__default__:toggle",
    });
    expect(global.rich.markdown).toContain("只影响未单独覆盖该字段的群");

    // 全局子卡与群子卡同构：目标群是 __default__
    const globalPanel = rulesPanelCard(service.context, "toggle", "__default__", "root");
    expect(globalPanel.ok).toBe(true);
    expect(globalPanel.rich.markdown).toContain("全局");

    // 覆盖率总览
    const overview = ruleOverridesCard(service.context, "root");
    expect(overview.ok).toBe(true);
    expect(overview.rich.markdown).toContain("共 2 个群有覆盖");
    expect(overview.rich.markdown).toContain("过滤");
    expect(overview.rich.markdown).toContain("关键词");

    // 非超管被拒
    const denied = ruleOverridesCard(service.context, "admin");
    expect(denied.ok).toBe(false);
    expect(denied.rich.markdown).toContain("仅超级管理员");
  });

  it("keeps every rules card inside the card layout limits", async () => {
    configStore.setOverride({ groupId: "g1", keywords: ["广告", "刷屏", "代刷", "外挂"] });
    const cards: Array<[string, unknown]> = [
      ["overview", rulesCard(service.context, "g1", "admin", ["rules"])],
      ["toggle", rulesPanelCard(service.context, "toggle", "g1", "admin")],
      ["decision", rulesPanelCard(service.context, "decision", "g1", "admin")],
      ["punish", rulesPanelCard(service.context, "punish", "g1", "admin")],
      ["keyword", rulesPanelCard(service.context, "keyword", "g1", "admin")],
      ["roster", rulesPanelCard(service.context, "roster", "g1", "admin")],
      ["welcome", rulesPanelCard(service.context, "welcome", "g1", "admin")],
      ["more", rulesPanelCard(service.context, "more", "g1", "admin")],
      ["global", rulesCard(service.context, "g1", "root", ["rules", "all"])],
      ["overrides", ruleOverridesCard(service.context, "root")],
    ];
    for (const [label, card] of cards) {
      expectWithinCardLimits(card as never, label);
    }
  });

  it("keeps /rules set as the fallback path, including all", async () => {
    const set = await service.handle("g1", "admin", "/rules set keywords 广告,刷屏");
    expect(set.ok).toBe(true);
    expect(configStore.get("g1").keywords).toEqual(["刷屏", "广告"]);

    const all = await service.handle("g1", "root", "/rules set all warning 全局文案");
    expect(all.ok).toBe(true);
    expect(configStore.default.warningMessage).toBe("全局文案");
  });

  it("H5 迎新：更多设置里能进子卡，开关与欢迎语可用", async () => {
    // 「更多设置」已经占满 5 行，迎新是**子卡**（不能再挤一行进去）
    const more = rulesPanelCard(service.context, "more", "g1", "admin");
    expect(JSON.stringify(more.rich.keyboard)).toContain(
      "cb:rules:panel:g1:welcome",
    );

    const panel = rulesPanelCard(service.context, "welcome", "g1", "admin");
    expect(panel.ok).toBe(true);
    expect(panel.rich.markdown).toContain("仅群内欢迎");
    const keyboard = JSON.stringify(panel.rich.keyboard);
    expect(keyboard).toContain("cb:rules:toggle:g1:welcomeEnabled");
    expect(keyboard).toContain("cb:rules:panel:g1:more");

    const on = await service.handle("g1", "admin", "/rules set welcome on");
    expect(on.ok, on.text).toBe(true);
    expect(configStore.get("g1").welcomeEnabled).toBe(true);

    const message = await service.handle(
      "g1",
      "admin",
      "/rules set welcomeMessage 欢迎 {成员} 进群",
    );
    expect(message.ok, message.text).toBe(true);
    expect(configStore.get("g1").welcomeMessage).toBe("欢迎 {成员} 进群");

    // 清空欢迎语 = 恢复默认
    await service.handle("g1", "admin", "/rules set welcomeMessage 清空");
    expect(configStore.get("g1").welcomeMessage).toBe(
      configStore.default.welcomeMessage,
    );
  });
});
