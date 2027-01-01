import { describe, expect, it } from "vitest";

import { AuditStatus, ModerationAction } from "../src/kernel/enums.js";
import { newIncomingMessage } from "../src/kernel/models.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { MessageGuardService } from "../src/modules/moderation/messageGuard.js";
import { RuleEngine } from "../src/modules/moderation/ruleEngine.js";
import { api, configStore, service } from "./helpers/commandHarness.js";

function verdict(
  keyword: string,
  content: string,
  exceptions: string[] = [],
): "hit" | "suspect" | "none" {
  const [match] = RuleEngine.fromKeywords([keyword], { exceptions }).evaluate(content);
  return match === undefined ? "none" : match.suspect ? "suspect" : "hit";
}

describe("关键词：碰巧包含的不算", () => {
  it.each([
    ["ad", "download adobe"],
    ["sb", "usb接口坏了"],
    ["nima", "animal"],
    ["110", "订单 21103"],
    ["vx", "https://b.com/video/BV1vx4y"],
    ["vx", "qm.qq.com/q/a1vX2"],
    ["vx", "<@!A1-VX-9> 你好"],
    ["ext", '<faceType=1,faceId="13",ext="eyJ0ZXh0IjoiIn0="> 哈哈'],
  ])("%s 不命中 %s", (keyword, content) => {
    expect(verdict(keyword, content)).toBe("none");
  });

  it.each([
    ["代考", "近代考古学讲座"],
    ["代写", "现代写作课"],
    ["加微", "如何添加微软输入法"],
    // 真的违规也可能被切成这样，所以只标疑似、留给人看
    ["办证", "代办证书"],
  ])("%s 在「%s」中只算疑似", (keyword, content) => {
    expect(verdict(keyword, content)).toBe("suspect");
  });
});

describe("关键词：原来能认出的写法照样命中", () => {
  it.each([
    ["vx", "加vx123"],
    ["vx", "加vxabc123"],
    ["VX", "ｖ信 vx：abc"],
    ["vx", "加我vx"],
    ["sb", "sbsb"],
    ["sb", "你是SB吗"],
    ["ad", "no ads please"],
    ["666", "66666"],
    ["110", "打110吧"],
    ["http", "https://a.com"],
    ["a.com", "https://a.com/x"],
    ["1234567", "91234567"],
    ["spam", "SPAM!"],
    ["porno", "pornography"],
    ["加v", "加vx"],
    ["<@", "<@!abc> 在吗"],
    ["加微", "添加微信"],
    ["加威", "添加威信"],
    ["代考", "近代考古群内有代考吗"],
    ["代考", "专业代考研究生英语"],
    ["代写", "大学代写作业"],
    ["刷单", "招人刷单位不限"],
    ["裸聊", "在线裸聊天"],
    ["发票", "代开发票"],
    ["兼职", "招兼职员工"],
    ["赌", "网上赌博"],
  ])("%s 命中 %s", (keyword, content) => {
    expect(verdict(keyword, content)).toBe("hit");
  });
});

describe("例外词", () => {
  it("只放过落在例外词里面的那一处", () => {
    expect(verdict("操", "明天体操比赛", ["体操"])).toBe("none");
    expect(verdict("操", "体操，操", ["体操"])).toBe("hit");
    expect(verdict("操", "体操操", ["体操"])).toBe("hit");
    expect(verdict("ab", "XABY", ["xaby"])).toBe("none");
  });

  it("已修改例外词立即生效，回执不带内容", async () => {
    configStore.setOverride({ groupId: "g1", keywords: ["操"] });
    const guard = new MessageGuardService(api, new RuleEngine(), configStore);
    const send = async () =>
      (await guard.handleMessage(newIncomingMessage("g1", "member", "m1", "体操"))).action;

    expect(await send()).toBe(ModerationAction.Warn);
    const added = await service.handle("g1", "admin", "/rules add exception 体操");
    expect(added.ok).toBe(true);
    expect(added.text).not.toContain("体操");
    expect(await send()).toBe(ModerationAction.Allow);
    // 只按内容删：不能把数字当成序号
    expect((await service.handle("g1", "admin", "/rules del exception 1")).ok).toBe(false);
    expect((await service.handle("g1", "admin", "/rules del exception 体操")).ok).toBe(true);
    expect(await send()).toBe(ModerationAction.Warn);

    await service.handle("g1", "admin", "/rules set exceptions 体操,操场");
    expect(configStore.get("g1").keywordExceptions).toEqual(["体操", "操场"]);
  });
});

describe("疑似命中", () => {
  it("不处罚、不警告，只记一条待处理的审计", async () => {
    configStore.setOverride({
      groupId: "g1",
      keywords: ["代考", "广告"],
      punishActions: { warn: true, recall: true, mute: true, kick: false, blacklist: false },
    });
    const auditLog = new AuditLogStore();
    const guard = new MessageGuardService(api, new RuleEngine(), configStore, auditLog);
    const muted = api.mutedMembers.length;
    const sent = api.sentMessages.length;

    const suspect = await guard.handleMessage(
      newIncomingMessage("g1", "member", "m1", "近代考古"),
    );
    expect(suspect.executed).toBe(false);
    expect(api.mutedMembers).toHaveLength(muted);
    expect(api.sentMessages).toHaveLength(sent);
    expect(auditLog.all().at(-1)).toMatchObject({
      action: "moderation:review",
      status: AuditStatus.Pending,
    });
    expect(auditLog.all().at(-1)?.reason).toContain("疑似命中关键词：代考");

    // 同一条消息里另有明确命中：照常处罚
    const real = await guard.handleMessage(
      newIncomingMessage("g1", "member", "m2", "近代考古 广告"),
    );
    expect(real.executed).toBe(true);
    expect(real.action).toBe(ModerationAction.Warn);
  });
});
