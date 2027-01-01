import { beforeEach, describe, expect, it } from "vitest";

import { handleOfficialEvent } from "../src/app/boot/officialEvents.js";
import { createRuntime } from "../src/app/runtime.js";
import type { Runtime } from "../src/app/runtimeTypes.js";
import type { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";
import type { GuideContext } from "../src/modules/guide/context.js";
import { welcomeCallbacks } from "../src/modules/guide/welcomeButtons.js";
import type { RichMessage } from "../src/bot/richMessages.js";

describe("欢迎卡按钮", () => {
  let runtime: Runtime;
  let api: FakeQQOfficialAPI;

  beforeEach(async () => {
    runtime = createRuntime(
      loadSettings({ DATABASE_URL: "memory", ADMIN_USER_IDS: "root" }),
    );
    await runtime.load();
    api = runtime.api as FakeQQOfficialAPI;
  });

  const join = async (): Promise<string> => {
    await handleOfficialEvent(runtime, {
      eventType: "GROUP_MEMBER_ADD",
      payload: { group_openid: "g1", member_openid: "newbie" },
    });
    return JSON.stringify(api.sentMessages.at(-1));
  };

  it("默认不带按钮", async () => {
    runtime.configStore.setOverride({ groupId: "g1", welcomeEnabled: true });
    expect(await join()).not.toContain("cb:welcome");
  });

  it("只放用得上的按钮：写了群规才有「查看群规」，有报名中的活动才有「查看活动」", async () => {
    runtime.configStore.setOverride({
      groupId: "g1",
      welcomeEnabled: true,
      welcomeButtons: true,
    });
    const bare = await join();
    expect(bare).toContain("cb:welcome:profile");
    expect(bare).not.toContain("cb:welcome:rules");
    expect(bare).not.toContain("cb:welcome:activity");

    runtime.configStore.setOverride({ groupId: "g1", groupRulesText: "友善交流" });
    const activity = runtime.activity.createActivity({
      groupId: "g1",
      title: "迎新会",
      createdBy: "root",
    });
    expect(await join()).not.toContain("cb:welcome:activity");
    runtime.activity.openActivity(activity.activityId);
    const full = await join();
    expect(full).toContain("cb:welcome:rules");
    expect(full).toContain("cb:welcome:activity");
  });

  describe("点击", () => {
    const sent: RichMessage[] = [];
    let privateOk: boolean;
    let now: number;
    let bound: boolean;

    beforeEach(() => {
      sent.length = 0;
      privateOk = true;
      bound = false;
      now = 0;
      runtime.configStore.setOverride({
        groupId: "g1",
        groupRulesText: "1. 友善交流\n2. 不发广告",
      });
    });

    const build = () => {
      const callbacks = welcomeCallbacks(
        {
          configStore: runtime.configStore,
          identityMap: { getQq: () => (bound ? "10001" : undefined) },
          activityMenu: () => ({ markdown: "活动列表", text: "活动列表" }),
          helpers: {
            sendPrivateCard: async (_userId: string, card: RichMessage) => {
              sent.push(card);
              return { ok: privateOk, detail: "" };
            },
          },
        } as unknown as GuideContext,
        () => now,
      );
      return (action: string, userId = "u1", groupId: string | undefined = "g1") =>
        "render" in callbacks
          ? callbacks.render({ action, userId, groupId } as never)
          : Promise.reject(new Error("应当是发送卡片的回调"));
    };

    it("私信成功时群内不出消息；连点只回一次", async () => {
      const click = build();
      expect(await click("rules")).toBeUndefined();
      expect(sent[0]!.markdown).toContain("1. 友善交流\n2. 不发广告");
      expect(await click("rules")).toBeUndefined();
      expect(sent).toHaveLength(1);
      now += 10_000;
      await click("rules");
      expect(sent).toHaveLength(2);
    });

    it("私信无法发送就在群内回，一分钟内同一按钮只回一次", async () => {
      privateOk = false;
      const click = build();
      expect((await click("rules"))?.markdown).toContain("友善交流");
      expect(await click("rules", "u2")).toBeUndefined();
      expect((await click("activity", "u2"))?.markdown).toBe("活动列表");
      now += 60_000;
      expect(await click("rules", "u3")).toBeDefined();
    });

    it("填写资料：未绑定的先教绑定；群内的那张不带指令按钮", async () => {
      privateOk = false;
      const click = build();
      const inGroup = JSON.stringify(await click("profile"));
      expect(JSON.stringify(sent[0])).toContain("/bind qq ");
      expect(inGroup).toContain("向其发送任意一条");
      expect(inGroup).not.toContain("/profile set");

      bound = true;
      await click("profile", "u2");
      expect(JSON.stringify(sent[1])).not.toContain("/bind qq");
    });

    it("不认识的动作、不在群内点：什么都不发", async () => {
      const click = build();
      expect(await click("toString")).toBeUndefined();
      expect(await click("rules", "u1", "")).toBeUndefined();
      expect(sent).toEqual([]);
    });
  });
});
