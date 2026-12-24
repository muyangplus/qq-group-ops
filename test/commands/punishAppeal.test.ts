import { appealCallbackCard } from "../../src/modules/sanctions/appealCommands.js";
import { punishCallbackCard } from "../../src/modules/sanctions/punishCommands.js";
import { describe, expect, it } from "vitest";

import { KeywordPunish } from "../../src/kernel/enums.js";
import { newIncomingMessage } from "../../src/kernel/models.js";
import {
  MessageGuardService,
  RAW_MESSAGE_EXCERPT_MAX,
} from "../../src/modules/moderation/messageGuard.js";
import { RuleEngine } from "../../src/modules/moderation/ruleEngine.js";
import { RichMessageSender } from "../../src/bot/richMessages.js";
import {
  api,
  appeals,
  blacklist,
  configStore,
  notifications,
  privateText,
  punishments,
  service,
} from "../helpers/commandHarness.js";

/**
 * §A5 / §B7 / §B8 的指令与卡片路径（共享夹具）。
 */
function createPunishment(userId: string, messageExcerpt = "") {
  return punishments.create({
    groupId: "g1",
    userId,
    ruleReason: "广告",
    messageId: "m1",
    ...(messageExcerpt.length > 0 ? { messageExcerpt } : {}),
    actions: {
      recalled: true,
      muted: true,
      muteDurationSeconds: 600,
      kicked: false,
      blacklist: "",
    },
  });
}

describe("CommandService · blacklist / punish / appeal", () => {
  it("lets moderators manage the group blacklist but not the global one", async () => {
    const denied = await service.handle("g1", "member", "/blacklist");
    expect(denied.ok).toBe(false);
    expect(denied.text).toContain("权限不足");

    const added = await service.handle("g1", "mod", "/blacklist add u3 广告");
    expect(added.ok).toBe(true);
    expect(added.text).toContain("10005");
    expect(blacklist.has("g1", "u3")).toBe(true);
    expect(api.removedMembers).toContainEqual(["g1", "u3"]);

    const globalDenied = await service.handle("g1", "mod", "/blacklist add 全局 u3");
    expect(globalDenied.ok).toBe(false);
    expect(globalDenied.text).toContain("仅超级管理员");

    const globalAdded = await service.handle("g1", "root", "/blacklist add 全局 u3 跨群骚扰");
    expect(globalAdded.ok).toBe(true);
    expect(blacklist.hasGlobal("u3")).toBe(true);

    const removed = await service.handle("g1", "mod", "/blacklist del u3");
    expect(removed.ok).toBe(true);
    // 本群条目已删除；全局条目仍在（全局命中优先）
    expect(blacklist.hasGroup("g1", "u3")).toBe(false);
    expect(blacklist.has("g1", "u3")).toBe(true);
    const removedGlobal = await service.handle("g1", "root", "/blacklist del u3 全局");
    expect(removedGlobal.ok).toBe(true);
    expect(blacklist.has("g1", "u3")).toBe(false);
  });

  it("shows the punish record list and denies members", async () => {
    const record = await createPunishment("member", "快来买广告");

    const denied = await service.handle("g1", "member", "/punish list");
    expect(denied.ok).toBe(false);

    const listed = await service.handle("g1", "mod", "/punish list");
    expect(listed.ok).toBe(true);
    expect(listed.text).toContain(`#${record.recordId}`);
    expect(listed.text).toContain("10001");

    // 规则与原文只在私信里展示
    const detail = await service.handle(undefined, "mod", `/punish #${record.recordId}`);
    expect(detail.ok).toBe(true);
    expect(detail.text).toContain("广告");
    // 原文只渲染一次（标题下第一段的引用段落），且后面的字段没被吞进引用
    expect(String(detail.rich?.markdown).match(/原文/gu) ?? []).toHaveLength(1);
    expect(String(detail.rich?.markdown)).toContain(
      "**原文**：\n> 快来买广告\n\n**群**：",
    );
  });

  it("submits an appeal, notifies subscribers and lets them release the punishment", async () => {
    notifications.subscribe("mod", "__all__", "punish");
    const record = await createPunishment("member");

    const submitted = await service.handle("g1", "member", `/appeal #${record.recordId} 我没发广告`);
    expect(submitted.ok).toBe(true);
    // 群内静默：结果只私信
    expect(submitted.silent).toBe(true);
    const receipt = api.sentPrivateMessages.find((item) => item.userOpenid === "member");
    expect(String(receipt?.markdown ?? receipt?.content)).toContain("申诉");
    const reviewerCard = api.sentPrivateMessages.find((item) => item.userOpenid === "mod");
    expect(String(reviewerCard?.markdown)).toContain("申诉通知");

    const appeal = appeals.pendingByPunishment(record.recordId)[0]!;
    const accepted = await appealCallbackCard(service.context, "accept", [appeal.appealId], "mod");
    expect(accepted?.text).toContain("申诉已通过");
    expect(api.mutedMembers).toContainEqual(["g1", "member", 0]);
    expect(punishments.get(record.recordId)?.status).toBe("released");
    expect(appeals.get(appeal.appealId)?.status).toBe("accepted");
  });

  it("动作没做成时，标题不写成已完成", async () => {
    const record = await createPunishment("member");
    const fail = async (): Promise<void> => {
      throw new Error("no permission");
    };
    api.removeGroupMember = fail;
    api.muteGroupMember = fail;
    const kicked = await punishCallbackCard(service.context, "kick", [record.recordId], "mod");
    expect(kicked?.text).toContain("没有移出群");
    expect(kicked?.text).not.toContain("已移出群");
    const muted = await punishCallbackCard(service.context, "setmute",
      [record.recordId, "3600"],
      "mod",
    );
    expect(muted?.text).toContain("禁言时长没有改成");
  });

  it("lets reviewers adjust the mute duration from the card callbacks", async () => {
    const record = await createPunishment("member");

    const options = await punishCallbackCard(service.context, "mute", [record.recordId], "mod");
    expect(options?.text).toContain("修改禁言时长");
    expect(options?.text).toContain("当前：禁言 10 分钟");
    expect(JSON.stringify(options?.rich.keyboard)).toContain("1小时");

    const updated = await punishCallbackCard(service.context, "setmute",
      [record.recordId, "3600"],
      "mod",
    );
    expect(updated?.text).toContain("已调整禁言时长");
    expect(api.mutedMembers.at(-1)).toEqual(["g1", "member", 3600]);
    expect(punishments.get(record.recordId)?.actions.muteDurationSeconds).toBe(3600);

    const denied = await punishCallbackCard(service.context, "release", [record.recordId], "member");
    expect(denied?.text).toContain("权限不足");
  });

  it("auto-submits a reason-less appeal when the private guide cannot be delivered", async () => {
    const record = await createPunishment("member");
    // 沙箱 / 没私聊过机器人：任何私信都发不出去
    api.failPrivateMessages = true;
    try {
      const result = await appealCallbackCard(service.context, "new", [record.recordId], "member");
      // 群里回一条不含申诉内容的提示
      expect(result?.ok).toBe(true);
      expect(result?.text).toContain("申诉已提交");
      expect(String(result?.rich?.markdown)).toContain("无理由");
      expect(String(result?.rich?.markdown)).toContain("<@!member>");
      // 申诉真的建了单，且理由为空
      const appeal = appeals.pendingByPunishment(record.recordId)[0];
      expect(appeal).toBeDefined();
      expect(appeal?.reason).toBe("");
    } finally {
      api.failPrivateMessages = false;
    }
  });

  it("stores the triggering message only when message retention is on", async () => {
    configStore.setOverride({
      groupId: "g1",
      keywords: ["广告"],
      punishActions: { warn: true, recall: false, mute: true, kick: false, blacklist: false },
      wordFilterEnabled: true,
    });
    const buildGuard = (): MessageGuardService =>
      new MessageGuardService(
        api,
        new RuleEngine(),
        configStore,
        undefined,
        undefined,
        new RichMessageSender(api),
        punishments,
      );

    // 默认 rawMessageRetentionDays = 0：不落库
    await buildGuard().handleMessage(
      newIncomingMessage("g1", "member", "m1", "这是广告 快来买"),
    );
    const withoutRetention = punishments
      .listForUser("g1", "member")
      .find((item) => item.messageId === "m1");
    expect(withoutRetention?.messageExcerpt).toBe("");

    // 开启 7 天后：落库原文（压成单行 + 截断）
    configStore.setOverride({ groupId: "g1", rawMessageRetentionDays: 7 });
    await buildGuard().handleMessage(
      newIncomingMessage("g1", "member", "m2", `这是广告\n${"长".repeat(300)}`),
    );
    // 按 messageId 取记录：这条用例只关心「原文有没有落库」，不依赖列表排序
    const record = punishments
      .listForUser("g1", "member")
      .find((item) => item.messageId === "m2");
    expect(record).toBeDefined();
    expect(record?.messageExcerpt.startsWith("这是广告 ")).toBe(true);
    expect(record?.messageExcerpt).not.toContain("\n");
    expect(record?.messageExcerpt).toHaveLength(RAW_MESSAGE_EXCERPT_MAX);
  });

  it("submits a reason-less appeal from the private card callback (muted-safe)", async () => {
    const record = await createPunishment("member");

    // 回调「直接提交」：不经过客户端发送，被禁言也能用
    const receipt = await appealCallbackCard(service.context, "submit", [record.recordId], "member");
    expect(receipt?.ok).toBe(true);
    expect(receipt?.text).toContain("申诉已提交");
    expect(JSON.stringify(receipt?.rich?.keyboard)).toContain("补充理由");
    const appeal = appeals.pendingByPunishment(record.recordId)[0];
    expect(appeal?.reason).toBe("");

    // 别人的处罚不能替人申诉（不产生任何卡片）
    const other = await createPunishment("other");
    const denied = await appealCallbackCard(service.context, "submit", [other.recordId], "member");
    expect(denied).toBeUndefined();
  });

  it("blocks repeat submissions while an appeal is pending", async () => {
    const record = await createPunishment("member");

    const first = await service.handle("g1", "member", `/appeal #${record.recordId} 误判`);
    expect(first.ok).toBe(true);

    // 再提交：被拦下（否则被处罚人可以反复刷单骚扰审核员）
    const again = await service.handle("g1", "member", `/appeal #${record.recordId} 再申一次`);
    expect(again.ok).toBe(false);
    expect(privateText("member")).toContain("已有待处理申诉");

    // 私信卡片的「直接提交」按钮同样被拦
    const viaButton = await appealCallbackCard(service.context, "submit", [record.recordId], "member");
    expect(viaButton?.ok).toBe(false);
    expect(viaButton?.text).toContain("已有待处理");

    // 群内「我要申诉」也不再重复发引导卡
    await appealCallbackCard(service.context, "new", [record.recordId], "member");
    expect(privateText("member")).toContain("已有待处理申诉");

    // 全程只有一条待处理申诉，理由没被覆盖
    const pending = appeals.listPending();
    expect(pending).toHaveLength(1);
    expect(pending[0]?.reason).toBe("误判");
  });

  it("notifies the appellant when the appeal is decided", async () => {
    notifications.subscribe("mod", "__all__", "punish");
    const record = await createPunishment("member");
    await service.handle("g1", "member", `/appeal #${record.recordId} 误判`);
    const appeal = appeals.pendingByPunishment(record.recordId)[0]!;

    // 驳回 → 申诉人自己收到结果
    await appealCallbackCard(service.context, "reject", [appeal.appealId], "mod");
    expect(privateText("member")).toContain("申诉已驳回");
    expect(privateText("member")).toContain("驳回");
  });

  it("adds an appeal button to the keyword warning card and records the punishment", async () => {
    configStore.setOverride({
      groupId: "g1",
      keywords: ["广告"],
      punishActions: { warn: true, recall: false, mute: true, kick: false, blacklist: false },
      wordFilterEnabled: true,
    });
    const guard = new MessageGuardService(
      api,
      new RuleEngine(),
      configStore,
      undefined,
      undefined,
      new RichMessageSender(api),
      punishments,
    );

    const result = await guard.handleMessage(
      newIncomingMessage("g1", "member", "m1", "这是广告"),
    );

    // 规则本身是「警告」，群配置额外要求禁言，因此 action 仍是 warn
    expect(result.action).toBe("warn");
    const warning = api.sentMessages.at(-1);
    expect(String(warning?.markdown)).toContain("处罚通知");
    expect(String(warning?.markdown)).not.toContain("命中规则");
    expect(JSON.stringify(warning?.keyboard)).toContain("appeal");
    const record = punishments.listForUser("g1", "member")[0]!;
    expect(record.actions.muted).toBe(true);
    expect(record.actions.muteDurationSeconds).toBe(configStore.get("g1").muteDurationSeconds);
    // §B8：被禁言时群里按钮点不动，所以群里那张卡必须给出私聊申诉的等价指令
    expect(String(warning?.markdown)).toContain(`/appeal #${record.recordId} <理由>`);
    expect(String(warning?.markdown)).toContain("点击下方按钮或私聊机器人发送");
  });

  it("keeps the appeal pending and says so when the official unmute fails", async () => {
    const record = await createPunishment("u3");
    const { appeal } = await appeals.submit({ punishment: record, userId: "u3", reason: "误判" });
    const mute = api.muteGroupMember.bind(api);
    api.muteGroupMember = async () => {
      throw new Error("no permission");
    };

    const accepted = await appealCallbackCard(service.context, "accept", [appeal.appealId], "mod");
    expect(accepted?.text).toContain("申诉未处理");
    expect(accepted?.text).not.toContain("申诉已通过");
    expect(appeals.get(appeal.appealId)?.status).toBe("pending");

    // 按钮与指令的回执标题都不能写成功
    const button = await punishCallbackCard(service.context, "release", [record.recordId], "mod");
    expect(button?.text).toContain("解除失败");
    const command = await service.handle("g1", "mod", `/punish release #${record.recordId}`);
    expect(command.text).toContain("解除失败");
    expect(command.text).toContain("生效中");
    expect(appeals.get(appeal.appealId)?.status).toBe("pending");

    api.muteGroupMember = mute;
    const retried = await appealCallbackCard(service.context, "accept", [appeal.appealId], "mod");
    expect(retried?.text).toContain("申诉已通过");
    expect(appeals.get(appeal.appealId)?.status).toBe("accepted");
    expect(punishments.get(record.recordId)?.status).toBe("released");
  });

  it("lets only one reviewer handle an appeal while QQ is still answering", async () => {
    const record = await createPunishment("u3");
    const { appeal } = await appeals.submit({ punishment: record, userId: "u3", reason: "误判" });
    let release: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      release = resolve;
    });
    api.muteGroupMember = () => answered;

    const accepting = appealCallbackCard(service.context, "accept", [appeal.appealId], "mod");
    const rejected = await appealCallbackCard(service.context, "reject", [appeal.appealId], "mod");
    expect(rejected?.text).toContain("正在处理这条申诉");

    release();
    expect((await accepting)?.text).toContain("申诉已通过");
    expect(appeals.get(appeal.appealId)?.status).toBe("accepted");
  });

  it("shows the matched rule and the excerpt only in DMs", async () => {
    const reveal = (card: { text: string; rich?: { markdown: string } | undefined } | undefined) =>
      `${card?.text}${card?.rich?.markdown}`;
    const open = async (groupId: string | undefined) => {
      const record = await punishments.create({
        groupId: "g1",
        userId: "u3",
        ruleReason: "命中关键词：代刷",
        messageExcerpt: "找我代刷",
        actions: {
          recalled: true,
          muted: true,
          muteDurationSeconds: 600,
          kicked: false,
          blacklist: "",
        },
      });
      const code = record.recordId;
      return [
        await service.handle(groupId, "mod", `/punish #${code}`),
        await punishCallbackCard(service.context, "view", [code], "mod", groupId),
        await punishCallbackCard(service.context, "setmute", [code, "3600"], "mod", groupId),
        await service.handle(groupId, "mod", `/punish release #${code}`),
      ].map(reveal);
    };

    for (const text of await open("g1")) {
      expect(text).toContain("命中规则");
      expect(text).toContain("私聊机器人");
      expect(text).not.toContain("代刷");
    }
    for (const text of await open(undefined)) {
      expect(text).toContain("命中关键词：代刷");
      expect(text).toContain("找我代刷");
    }
  });
});
