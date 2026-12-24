import { beforeEach, describe, expect, it } from "vitest";

import { handleOfficialEvent } from "../src/app/boot/officialEvents.js";
import { createRuntime } from "../src/app/runtime.js";
import type { Runtime } from "../src/app/runtimeTypes.js";
import type { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";

describe("加好友、进群引导（ADR-0110）", () => {
  let runtime: Runtime;
  let api: FakeQQOfficialAPI;

  beforeEach(() => {
    runtime = createRuntime(loadSettings({ ADMIN_USER_IDS: "root" }));
    api = runtime.api as FakeQQOfficialAPI;
  });

  const friendAdded = { eventType: "FRIEND_ADD", payload: { openid: "u1" } };
  const botAdded = {
    eventType: "GROUP_ADD_ROBOT",
    payload: { group_openid: "g1", op_member_openid: "u2" },
  };
  const sentTo = (userId: string): string =>
    JSON.stringify(api.sentPrivateMessages.filter((item) => item.userOpenid === userId));

  it("默认关：不发给任何人", async () => {
    await handleOfficialEvent(runtime, friendAdded);
    await handleOfficialEvent(runtime, botAdded);
    expect(sentTo("u1")).toBe("[]");
    expect(sentTo("u2")).toBe("[]");
  });

  it("打开后：私信加好友的人和拉机器人进群的人，群里不发", async () => {
    await runtime.platform.set("newcomerGuideEnabled", "on");
    await handleOfficialEvent(runtime, friendAdded);
    await handleOfficialEvent(runtime, botAdded);
    expect(sentTo("u1")).toContain("/bind qq");
    expect(sentTo("u2")).toContain("/bind group");
    expect(api.sentMessages).toHaveLength(0);
  });

  it("静默期间、事件缺人时不发", async () => {
    await runtime.platform.set("newcomerGuideEnabled", "on");
    await handleOfficialEvent(runtime, { eventType: "GROUP_ADD_ROBOT", payload: { group_openid: "g1" } });
    runtime.stop.silence({ untilMs: null, by: "root" });
    await handleOfficialEvent(runtime, friendAdded);
    expect(sentTo("u1")).toBe("[]");
    runtime.stop.resume("root");
  });
});
