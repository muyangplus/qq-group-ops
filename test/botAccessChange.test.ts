import { describe, expect, it } from "vitest";

import { handleOfficialEvent } from "../src/app/boot/officialEvents.js";
import { createRuntime } from "../src/app/runtime.js";
import { QQOfficialEventMapper } from "../src/infra/qq/qqOfficialEventMapper.js";
import type { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";
import { describeBotAccessChange } from "../src/modules/notifications/botAccessChange.js";

const GROUP = "g1";

async function harness() {
  const runtime = createRuntime(
    loadSettings({ DATABASE_URL: "memory", ADMIN_USER_IDS: "root" }),
  );
  await runtime.load();
  runtime.seedSuperAdminNotifications();
  const sent = (runtime.api as FakeQQOfficialAPI).sentPrivateMessages;
  return {
    runtime,
    sent,
    emit: (eventType: string, payload: Record<string, unknown>) =>
      handleOfficialEvent(runtime, {
        eventType,
        payload: { group_openid: GROUP, timestamp: 1_796_119_332, ...payload },
      }),
  };
}

describe("机器人权限变化", () => {
  it("被取消管理员：私信超管，说明做不了什么和如何恢复，不贴原始内容", async () => {
    const { emit, sent } = await harness();
    await emit("GROUP_MEMBER_ROLE_CHANGE", {
      member_openid: "bot",
      op_member_openid: "owner",
      member_role: "member",
      previous_member_role: "admin",
    });
    expect(sent.map((message) => message.userOpenid)).toEqual(["root"]);
    const text = sent[0]?.markdown ?? "";
    expect(text).toContain("机器人不再是群管理员");
    expect(text).toContain("审批入群");
    expect(text).toContain("恢复方法");
    expect(text).not.toContain("payload");
    expect(JSON.stringify(sent[0])).toContain("cb:notify:unsub:bot_access");
  });

  it("设为管理员但有权限没给：列出缺的那几项", () => {
    const change = describeBotAccessChange("GROUP_MEMBER_ROLE_CHANGE", {
      member_role: "admin",
      previous_member_role: "member",
      admin_permissions: [
        { permission: "remove_member", group_authorized: true },
        { permission: "recall_others_message", group_authorized: false },
        { permission: "at_all_members", group_authorized: false },
      ],
    });
    expect(change?.restored).toBe(false);
    expect(change?.lines[0]).toBe("尚未授予的权限：撤回他人的消息、@全体成员。");
  });

  it("一次改多项权限：关闭的和打开的都写", () => {
    const change = describeBotAccessChange("GROUP_BOT_PERMISSION_CHANGE", {
      changes: [
        { permission: "remove_member", enabled: false },
        { permission: "some_new_permission", enabled: false },
        { permission: "recall_others_message", enabled: true },
      ],
    });
    expect(change?.lines.slice(0, 2)).toEqual([
      "当前不可用：移出成员、some_new_permission。",
      "当前可用：撤回他人的消息。",
    ]);
  });

  it("接收范围变化：提醒，并更新 /status 显示的全量消息模式", async () => {
    const { runtime, emit, sent } = await harness();
    await emit("GROUP_BOT_RECV_SCOPE_CHANGE", {
      recv_msg_setting: "only_mention",
      previous_recv_msg_setting: "all",
    });
    expect(runtime.groupMessageMode.get(GROUP)).toBe("at_only");
    expect(sent[0]?.markdown).toContain("机器人无法接收所有消息");
    await emit("GROUP_BOT_RECV_SCOPE_CHANGE", {
      recv_msg_setting: "all",
      previous_recv_msg_setting: "only_mention",
    });
    expect(runtime.groupMessageMode.get(GROUP)).toBe("all");
    expect(sent[1]?.markdown).toContain("机器人已可接收所有消息");
  });

  it("主动消息开关：关闭和恢复各说一次；没变化不算", () => {
    const describeSwitch = (now: boolean, before: boolean) =>
      describeBotAccessChange("GROUP_BOT_PROACTIVE_MSG_CHANGE", {
        allow_proactive_msg: now,
        previous_allow_proactive_msg: before,
      });
    expect(describeSwitch(false, true)?.restored).toBe(false);
    expect(describeSwitch(true, false)?.restored).toBe(true);
    expect(describeSwitch(true, true)).toBeUndefined();
  });

  it("字段无法识别时退回通用卡片，附原始内容", async () => {
    const { emit, sent } = await harness();
    await emit("GROUP_BOT_PERMISSION_CHANGE", { surprise: 1 });
    expect(sent[0]?.markdown).toContain("机器人权限变化");
    expect(sent[0]?.markdown).toContain("surprise");
  });

  it("退订后不再收到；同类事件每次都回调", async () => {
    const { runtime, emit, sent } = await harness();
    runtime.notifications.unsubscribe("root", "__all__", "bot_access");
    await emit("GROUP_BOT_PROACTIVE_MSG_CHANGE", {
      allow_proactive_msg: false,
      previous_allow_proactive_msg: true,
    });
    expect(sent).toEqual([]);

    const seen: string[] = [];
    const mapper = new QQOfficialEventMapper({
      onUnhandledEvent: (info) => seen.push(info.eventType),
    });
    mapper.map("GROUP_BOT_PERMISSION_CHANGE", {});
    mapper.map("GROUP_BOT_PERMISSION_CHANGE", {});
    expect(seen).toHaveLength(2);
  });
});
