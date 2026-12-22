import { describe, expect, it } from "vitest";

import { ModerationAction } from "../src/kernel/enums.js";
import { newIncomingMessage } from "../src/kernel/models.js";
import { MessageJudge } from "../src/modules/moderation/messageVerdict.js";
import { RuleEngine } from "../src/modules/moderation/ruleEngine.js";
import { GroupConfigStore } from "../src/modules/rules/groupConfig.js";

/** 群消息审查的判定层：只读配置，不需要官方 API 替身。 */
describe("MessageJudge", () => {
  const message = (content: string, userId = "u1") =>
    newIncomingMessage("g1", userId, "m1", content);

  it("merges the static rule action with the group's punish actions", () => {
    const configStore = new GroupConfigStore();
    configStore.setOverride({
      groupId: "g1",
      muteDurationSeconds: 60,
      punishActions: { warn: false, recall: false, mute: true, kick: false, blacklist: false },
    });
    const judge = new MessageJudge(
      new RuleEngine([
        { ruleId: "s", pattern: "坏", action: ModerationAction.Recall },
      ]),
      configStore,
      undefined,
    );

    expect(judge.judge(message("坏消息"))).toMatchObject({
      hit: true,
      action: ModerationAction.Recall,
      plan: {
        recall: true,
        mute: true,
        kick: false,
        blacklist: false,
        // 有处置动作就一定带警告卡，即使群里没勾「警告」
        warn: true,
        muteDurationSeconds: 60,
      },
    });
  });

  it("reports why a message is let through", () => {
    const configStore = new GroupConfigStore();
    configStore.setOverride({
      groupId: "g1",
      keywords: ["广告"],
      userWhitelist: ["friend"],
    });
    const judge = new MessageJudge(new RuleEngine(), configStore, undefined);

    expect(judge.judge(message("你好"))).toEqual({ hit: false, reason: "no_match" });
    expect(judge.judge(message("广告", "friend"))).toEqual({
      hit: false,
      reason: "whitelisted",
    });

    configStore.setOverride({ groupId: "g1", wordFilterEnabled: false });
    expect(judge.judge(message("广告"))).toEqual({ hit: false, reason: "disabled" });
  });
});
