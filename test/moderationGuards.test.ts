import { beforeEach, describe, expect, it } from "vitest";

import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { QQOfficialEventMapper } from "../src/infra/qq/qqOfficialEventMapper.js";
import { AuditStatus, ModerationAction } from "../src/kernel/enums.js";
import { type IncomingMessage, newIncomingMessage } from "../src/kernel/models.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { BlacklistService } from "../src/modules/blacklist/blacklist.js";
import { detectAds } from "../src/modules/moderation/adDetector.js";
import { escalationFor } from "../src/modules/moderation/escalation.js";
import { MessageGuardService } from "../src/modules/moderation/messageGuard.js";
import { RuleEngine } from "../src/modules/moderation/ruleEngine.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { GroupConfigStore } from "../src/modules/rules/groupConfig.js";
import type { GroupConfigOverride } from "../src/modules/rules/groupConfigCore.js";
import { parseRuleSetting } from "../src/modules/rules/ruleParsing.js";
import { PunishmentService } from "../src/modules/sanctions/punishments.js";

const START = Date.parse("2026-12-22T00:00:00Z");
const DAY = 86_400_000;

let api: FakeQQOfficialAPI;
let auditLog: AuditLogStore;
let configStore: GroupConfigStore;
let punishments: PunishmentService;
let guard: MessageGuardService;
let clock: number;
let serial: number;
let joinedAt: Date | undefined;

beforeEach(() => {
  api = new FakeQQOfficialAPI();
  auditLog = new AuditLogStore();
  configStore = new GroupConfigStore({ groupId: "__default__" });
  clock = START;
  serial = 0;
  joinedAt = undefined;
  const blacklist = new BlacklistService(api);
  punishments = new PunishmentService(api, blacklist, { now: () => new Date(clock) });
  guard = new MessageGuardService(
    api,
    new RuleEngine(),
    configStore,
    auditLog,
    new PermissionService({
      superAdminIds: new Set(),
      groupAdminIds: new Map(),
      moderatorIds: new Map([["g1", new Set(["mod"])]]),
    }),
    undefined,
    punishments,
    blacklist,
    { joinedAt: () => joinedAt, isKnownGroupNumber: (number) => number === "654321" },
  );
});

const configure = (override: Omit<GroupConfigOverride, "groupId">): void =>
  configStore.setOverride({ groupId: "g1", ...override });

function send(content: string, extras: Partial<IncomingMessage> = {}, userId = "u1") {
  serial += 1;
  return guard.handleMessage({
    ...newIncomingMessage("g1", userId, `m${serial}`, content),
    receivedAt: new Date(clock),
    ...extras,
  });
}

describe("默认均关", () => {
  it("连发、链接、卡片都不处理", async () => {
    for (let index = 0; index < 30; index += 1) {
      const result = await send("https://evil.example.com 加群 123456789", {
        cards: [{ type: "miniapp" }],
      });
      expect(result.matches).toEqual([]);
    }
    expect(auditLog.all()).toEqual([]);
  });
});

describe("刷屏", () => {
  it("发满条数时禁言，并把这一波前面的消息一起撤回", async () => {
    configure({ floodEnabled: true, floodMaxMessages: 3 });
    await send("一");
    await send("二");
    const result = await send("三");
    expect(result.action).toBe(ModerationAction.Mute);
    expect(api.recalledMessages.map(([, id]) => id).sort()).toEqual(["m1", "m2", "m3"]);
    expect(api.mutedMembers).toEqual([["g1", "u1", 600]]);
    expect(punishments.listByGroup("g1")[0]).toMatchObject({ source: "flood" });
  });

  it("同一波的后续消息只补撤回，不重复处罚", async () => {
    configure({ floodEnabled: true, floodMaxMessages: 3 });
    for (const text of ["一", "二", "三", "四", "五"]) {
      await send(text);
    }
    expect(api.mutedMembers).toHaveLength(1);
    expect(api.recalledMessages).toHaveLength(5);
    expect(punishments.listByGroup("g1")).toHaveLength(1);
    expect(api.sentMessages).toHaveLength(1);
  });

  it("刷屏没勾撤回：同时命中的关键词只撤回当前这条", async () => {
    configure({
      floodEnabled: true,
      floodMaxMessages: 3,
      floodActions: { recall: false, mute: true, kick: false, blacklist: false, warn: true },
      wordFilterEnabled: true,
      keywords: ["兼职刷单"],
      punishActions: { recall: true, mute: false, kick: false, blacklist: false, warn: true },
    });
    await send("一");
    await send("二");
    await send("兼职刷单");
    expect(api.recalledMessages.map(([, id]) => id)).toEqual(["m3"]);
    expect(api.mutedMembers).toHaveLength(1);
  });

  it("后续消息命中仅警告的关键词：照样撤回", async () => {
    configure({
      floodEnabled: true,
      floodMaxMessages: 3,
      wordFilterEnabled: true,
      keywords: ["兼职刷单"],
      punishActions: { recall: false, mute: false, kick: false, blacklist: false, warn: true },
    });
    for (const text of ["一", "二", "三", "兼职刷单"]) {
      await send(text);
    }
    expect(api.recalledMessages.map(([, id]) => id)).toContain("m4");
    expect(api.mutedMembers).toHaveLength(1);
  });

  it("慢慢发、不同的人发，都不算", async () => {
    configure({ floodEnabled: true, floodMaxMessages: 3 });
    for (const text of ["一", "二", "三", "四"]) {
      await send(text);
      clock += 6_000;
    }
    await send("甲", {}, "a");
    await send("乙", {}, "b");
    await send("丙", {}, "c");
    expect(api.recalledMessages).toEqual([]);
  });

  it("按发送时间算：断线后一次补发的旧消息不算刷屏", async () => {
    configure({ floodEnabled: true, floodMaxMessages: 3 });
    for (let index = 0; index < 6; index += 1) {
      await send(`第 ${index} 条`, { sentAt: new Date(START - (6 - index) * 20_000) });
    }
    expect(api.recalledMessages).toEqual([]);
  });

  it("重复同一句话算刷屏；只有图片的消息不算重复，但计入条数", async () => {
    configure({ floodEnabled: true, floodMaxMessages: 8, floodMaxRepeats: 3 });
    for (let index = 0; index < 7; index += 1) {
      expect((await send("")).matches).toEqual([]);
    }
    expect((await send("")).matches[0]?.reason).toContain("10 秒内发了 8 条");
    clock += 60_000;
    await send("代写 作业");
    clock += 15_000;
    await send("代写作业");
    clock += 15_000;
    expect((await send("代写作业")).matches[0]?.reason).toContain("3 次");
  });

  it("同一条消息重复推送只算一次；审核员和 QQ 群管理员不受影响", async () => {
    configure({ floodEnabled: true, floodMaxMessages: 3 });
    for (let index = 0; index < 4; index += 1) {
      await send("同一条", { messageId: "same" });
      await send(`审核员 ${index}`, {}, "mod");
      await send(`群主 ${index}`, { fromStaff: true }, "owner");
    }
    expect(api.recalledMessages).toEqual([]);
  });
});

describe("广告识别", () => {
  const all = { blockLinks: true, blockGroupNumbers: true, blockCards: true };
  const scan = (content: string, allowedHosts: string[] = []) =>
    detectAds(newIncomingMessage("g", "u", "m", content), { ...all, allowedHosts }, (n) => n === "654321")
      .map(({ kind, detail, suspect }) => `${suspect ? "?" : ""}${kind}${detail && `:${detail}`}`);

  it.each([
    ["看这里https://a.example.com/x真好", "外部链接:a.example.com"],
    ["加 xxx888.com 领取", "外部链接:xxx888.com"],
    ["www.foo.net", "外部链接:www.foo.net"],
    ["https://docs.qq.com@evil.com/", "外部链接:evil.com"],
    ["https://evil.com/?u=docs.qq.com", "外部链接:evil.com"],
    ["https://docs.qq.com.evil.com", "外部链接:docs.qq.com.evil.com"],
    ["https://qm.qq.com/q/abc", "群号:加群链接"],
    ["加群：123456789", "群号"],
    ["QQ群 12345678 欢迎", "群号"],
    ["123456789 加群", "群号"],
  ])("算广告：%s", (text, expected) => {
    expect(scan(text, ["docs.qq.com", "qq.com"])).toContain(expected);
  });

  it.each([
    "https://docs.qq.com/form/1",
    "docs.qq.com/form/1",
    "我的邮箱是 abc@163.com",
    "改一下 main.py 和 README.md，升到 1.1.0",
    "学号 99999999999",
    "加群后把学号 22101234 发我",
    "电话 99999999999",
    "本群群号 654321",
    "今天 3.14 分",
    '<faceType=1,faceId="1",ext="eyJ0ZXh0IjoiYS5jb20ifQ=="> 哈哈',
  ])("不算：%s", (text) => {
    expect(scan(text, ["docs.qq.com"])).toEqual([]);
  });

  it.each(["用 ASP.NET 写的", "https://中文.com", "群：20261222", "裙 123456789"])(
    "无法确定：%s",
    (text) => {
      const found = scan(text);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((item) => item.startsWith("?"))).toBe(true);
    },
  );

  it("允许的网址后面跟着标点也放行；标点后面的别的网址照拦", () => {
    const rules = {
      blockLinks: true,
      blockGroupNumbers: true,
      blockCards: true,
      allowedHosts: ["bilibili.com"],
    };
    const found = (content: string) =>
      detectAds(newIncomingMessage("g1", "u1", "m1", content), rules).map(
        ({ detail }) => detail,
      );
    for (const text of [
      "https://bilibili.com,然后",
      "(https://bilibili.com)",
      "[视频](https://www.bilibili.com)",
      "https://bilibili.com...",
      'https://bilibili.com"',
      "发到 li.wang@xx.edu.cn 或 zhang.top@qq.com",
    ]) {
      expect(found(text), text).toEqual([]);
    }
    expect(found("https://bilibili.com,evil.com")).toEqual(["evil.com"]);
    expect(found("https://bilibili.com@evil.com/a")).toEqual(["evil.com"]);
    expect(found("https://evil.com:abc")).toEqual(["evil.com"]);
    expect(found("evil.top@张三")).toEqual(["evil.top"]);
  });

  it("分享卡片：允许的网址、位置和图片不算，群相册转人工", () => {
    const card = (type: string, url?: string) =>
      detectAds(
        { ...newIncomingMessage("g", "u", "m", ""), cards: [{ type, ...(url ? { url } : {}) }] },
        { ...all, allowedHosts: ["b23.tv"] },
      ).map((finding) => finding.suspect);
    expect(card("miniapp")).toEqual([false]);
    expect(card("contact_card")).toEqual([false]);
    expect(card("tuwen", "https://b23.tv/x")).toEqual([]);
    expect(card("map")).toEqual([]);
    expect(card("feed", "https://h5.qzone.qq.com/x")).toEqual([true]);
    expect(card("feed", "https://evil.com/x")).toEqual([false]);
    expect(card("something_new")).toEqual([true]);
  });
});

describe("拦截广告", () => {
  it("撤回并警告；群内只写类别，不写网址", async () => {
    configure({ blockLinks: true });
    await send("https://evil.com/x");
    expect(api.recalledMessages).toEqual([["g1", "m1"]]);
    expect(api.mutedMembers).toEqual([]);
    expect(api.sentMessages[0]?.content).not.toContain("evil.com");
    expect(punishments.listByGroup("g1")[0]?.ruleReason).toBe("外部链接：evil.com");
  });

  it("无法确定的只转人工，不处罚", async () => {
    configure({ blockLinks: true, keywords: ["代考"] });
    for (const text of ["ASP.NET 作业", "近代考古 ASP.NET"]) {
      const result = await send(text);
      expect(result).toMatchObject({ action: ModerationAction.Review, executed: false });
    }
    expect(api.recalledMessages).toEqual([]);
    expect(auditLog.all().at(-1)?.status).toBe(AuditStatus.Pending);
  });

  it("仅检查新成员：老成员和查不到进群时间的都放过", async () => {
    configure({ blockLinks: true, adNewcomerDays: 7 });
    expect((await send("https://evil.com")).matches).toEqual([]);
    joinedAt = new Date(START - 8 * DAY);
    expect((await send("https://evil.com")).matches).toEqual([]);
    joinedAt = new Date(START - DAY);
    expect((await send("https://evil.com")).matches).toHaveLength(1);
  });
});

describe("屡犯加重", () => {
  beforeEach(() =>
    configure({
      keywords: ["违禁词"],
      escalationEnabled: true,
      punishActions: { warn: true, recall: true, mute: false, kick: false, blacklist: true },
    }),
  );

  it("首次警告，再犯禁言 10 分钟，第三次起禁言 1 天；撤回照旧，不拉黑", async () => {
    for (let index = 0; index < 4; index += 1) {
      await send("违禁词");
      clock += 3_600_000;
    }
    expect(api.recalledMessages).toHaveLength(4);
    expect(api.mutedMembers.map(([, , seconds]) => seconds)).toEqual([600, 86_400, 86_400]);
    expect(punishments.listByGroup("g1").map((record) => record.actions.blacklist)).toEqual(
      ["", "", "", ""],
    );
  });

  it("仅警告不撤回时也要计次", async () => {
    configure({ punishActions: { warn: true, recall: false, mute: false, kick: false, blacklist: false } });
    await send("违禁词");
    clock += 3_600_000;
    await send("违禁词");
    expect(api.mutedMembers).toEqual([["g1", "u1", 600]]);
  });

  it("已解除的不算，过了统计期的不算，别人的不算", async () => {
    await send("违禁词");
    await punishments.release({ code: punishments.listByGroup("g1")[0]!.recordId, actorId: "mod" });
    clock += 3_600_000;
    await send("违禁词");
    clock += 31 * DAY;
    await send("违禁词");
    await send("违禁词", {}, "u2");
    expect(api.mutedMembers).toEqual([]);
  });

  it("设成不处理的规则不会因为开了加重而处罚", async () => {
    configure({ punishActions: { warn: false, recall: false, mute: false, kick: false, blacklist: false } });
    await send("违禁词");
    clock += 3_600_000;
    await send("违禁词");
    expect(api.mutedMembers).toEqual([]);
    expect(punishments.listByGroup("g1")).toEqual([]);
  });

  it("一分钟内的连续违规计为一次", () => {
    const at = (seconds: number): Date => new Date(START + seconds * 1000);
    const steps = ["warn", "600", "kick"];
    expect(escalationFor([], at(0), steps)).toEqual({ level: 1, step: { kind: "warn" } });
    expect(escalationFor([at(0), at(20)], at(40), steps).level).toBe(1);
    expect(escalationFor([at(0), at(20)], at(70), steps)).toEqual({
      level: 2,
      step: { kind: "mute", seconds: 600 },
    });
    expect(escalationFor([at(0), at(100), at(200)], at(300), steps).step).toEqual({ kind: "kick" });
  });
});

describe("规则取值", () => {
  const parse = (field: string, value: string) =>
    parseRuleSetting("g1", field, value, configStore);

  it("允许网址只留域名，乱写的报错", () => {
    expect(parse("allowedHosts", "https://www.hue.edu.cn/a，docs.qq.com:443").allowedHosts)
      .toEqual(["hue.edu.cn", "docs.qq.com"]);
    expect(() => parse("allowedHosts", "随便写")).toThrow("不是有效的网址");
  });

  it("改名前的中文字段名和动作名仍然可用", () => {
    expect(parse("拦链接", "on").blockLinks).toBe(true);
    expect(parse("拦截链接", "on").blockLinks).toBe(true);
    expect(parse("拦群号", "on").blockGroupNumbers).toBe(true);
    expect(parse("放行网址", "qq.com").allowedHosts).toEqual(["qq.com"]);
    expect(parse("要求在名单里", "on").joinRequireListed).toBe(true);
    expect(parse("escalationSteps", "踢出,移出群,移出").escalationSteps)
      .toEqual(["kick", "kick", "kick"]);
  });

  it("屡犯各档保持顺序；数字超范围、条数过小都拒绝", () => {
    expect(parse("escalationSteps", "警告,600,600,踢出").escalationSteps)
      .toEqual(["warn", "600", "600", "kick"]);
    expect(() => parse("escalationSteps", "警告,5")).toThrow("屡犯处理");
    expect(() => parse("floodMaxMessages", "1")).toThrow("刷屏条数");
    expect(parse("floodMaxRepeats", "0").floodMaxRepeats).toBe(0);
  });
});

describe("官方事件", () => {
  const map = (data: Record<string, unknown>) =>
    new QQOfficialEventMapper().map("GROUP_MESSAGE_CREATE", {
      id: "m1",
      group_openid: "g1",
      author: { member_openid: "u1", member_role: "member" },
      ...data,
    });

  it("读出卡片、发送时间；没有正文的卡片消息也收", () => {
    expect(
      map({
        message_type: 3,
        timestamp: "2026-12-22T10:00:00+08:00",
        ark_data: { ark_type: "tuwen", fields: { jump_url: "https://evil.com" } },
      }),
    ).toMatchObject({
      content: "",
      sentAt: new Date("2026-12-22T02:00:00Z"),
      cards: [{ type: "tuwen", url: "https://evil.com" }],
    });
  });

  it("合并转发里的内容要看，引用别人的话不看", () => {
    const msg_elements = [{ message_type: 0, content: "https://evil.com" }];
    expect(map({ message_type: 102, content: "", msg_elements })).toMatchObject({
      forwardedTexts: ["https://evil.com"],
    });
    expect(map({ message_type: 103, content: "这是广告吧", msg_elements })).not.toHaveProperty(
      "forwardedTexts",
    );
  });

  it("认出群主、管理员和其他机器人", () => {
    const staff = (author: Record<string, unknown>) =>
      map({ content: "hi", author: { member_openid: "u1", ...author } });
    expect(staff({ member_role: "owner" })).toMatchObject({ fromStaff: true });
    expect(staff({ bot: true })).toMatchObject({ fromStaff: true });
    expect(staff({ member_role: "member", bot: false })).not.toHaveProperty("fromStaff");
  });
});
