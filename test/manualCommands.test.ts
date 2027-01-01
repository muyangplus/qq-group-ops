import { describe, expect, it } from "vitest";

import { encodeCallback, parseCallback } from "../src/bot/callbackData.js";
import { renderCard, type CardButton } from "../src/bot/cardTemplate.js";
import { FakeQueryable } from "./helpers/fakeQueryable.js";
import { createPersistentRuntime } from "./helpers/persistenceRuntime.js";

/** ADR-0116：群里的按钮填入指令、由本人发送；私信里只替换要确认的按钮。 */

const modal = { content: "确认？", confirmText: "确认", cancelText: "取消" };

function setup() {
  const runtime = createPersistentRuntime(new FakeQueryable());
  runtime.identityMap.bindUser("root", "10001");
  runtime.identityMap.bindUser("bad", "10002");
  runtime.identityMap.bindGroup("g1", "654321");
  const resolve = runtime.commandService.manualCommands();
  const commandOf = (data: string, groupId: string | undefined = "g1") =>
    resolve(parseCallback(data)!, groupId);
  const privately = (data: string) => resolve(parseCallback(data)!, undefined);
  const sent: Array<{ type: number; data: string; enter?: boolean; modal?: unknown }> = [];
  for (const name of ["sendGroupMessage", "sendPrivateMessage"] as const) {
    runtime.api[name] = (async (...args: unknown[]) => {
      const options = args[3] as
        | { keyboard?: { content: { rows: Array<{ buttons: Array<{ action: never }> }> } } }
        | undefined;
      for (const row of options?.keyboard?.content.rows ?? []) {
        sent.push(...row.buttons.map((button) => button.action));
      }
      return { id: "m" };
    }) as never;
  }
  const card = (...buttons: CardButton[]) =>
    renderCard({ title: "测试", rows: buttons.map((button) => [button]) });
  return { runtime, commandOf, privately, sent, card };
}

const kick: CardButton = {
  id: "kick",
  label: "踢出",
  visitedLabel: "已踢出",
  callbackData: encodeCallback("punish", "kick", "ABC234"),
  modal,
};
const view: CardButton = {
  id: "view",
  label: "详情",
  callbackData: encodeCallback("punish", "view", "ABC234"),
};
const join: CardButton = {
  id: "join",
  label: "我要报名",
  callbackData: encodeCallback("activity", "join", "#ABC234"),
  modal,
};
const approve: CardButton = { id: "ok", label: "同意", command: "/approve #ABC234", modal };

describe("发送前替换按钮", () => {
  it("群内：有等价指令的都仅填入，不弹窗；成员点的报名保持回调", async () => {
    const { runtime, sent, card } = setup();
    await runtime.richMessages.sendToGroup("g1", card(kick, view, join, approve));

    expect(sent[0]).toMatchObject({ type: 2, data: "/punish kick #ABC234", enter: false });
    expect(sent[1]).toMatchObject({ type: 2, data: "/punish #ABC234", enter: false });
    expect(sent[2]).toMatchObject({ type: 1, modal });
    expect(sent[3]).toMatchObject({ type: 2, data: "/approve #ABC234", enter: false });
    expect([sent[0], sent[1], sent[3]].every((action) => !action?.modal)).toBe(true);
  });

  it("私信中：只替换要确认的按钮", async () => {
    const { runtime, sent, card } = setup();
    await runtime.richMessages.sendToUser("root", card(kick, view, join, approve));

    expect(sent.map(({ type, data }) => [type, data])).toEqual([
      [2, "/punish kick #ABC234"],
      [1, "cb:punish:view:ABC234"],
      [1, "cb:activity:join:#ABC234"],
      [2, "/approve #ABC234"],
    ]);
    expect(sent.map((action) => action.modal !== undefined)).toEqual([false, false, true, false]);
  });
});

describe("等价指令", () => {
  it("成员在群内点的按钮没有等价指令", () => {
    const { commandOf } = setup();
    for (const data of [
      "cb:activity:join:#A",
      "cb:activity:quit:#A",
      "cb:activity:info:#A",
      "cb:activity:subscribe:g1:on",
      "cb:poll:vote:A:0",
      "cb:poll:result:A",
      "cb:form:open:A",
      "cb:appeal:new:A",
      "cb:welcome:rules",
    ]) {
      expect(commandOf(data), data).toBeUndefined();
    }
  });

  it("目标是其他群时不转换，免得改错群", () => {
    const { commandOf } = setup();
    for (const data of [
      "cb:rules:toggle:g2:enabled:off",
      "cb:pending:page:g2:1",
      "cb:status:view:g2",
      "cb:audit:page:g2:20:1",
      "cb:blacklist:del:group:g2:bad:1",
      "cb:notify:set:join:g2:on",
    ]) {
      expect(commandOf(data), data).toBeUndefined();
    }
  });

  it("填进去的指令都能执行", async () => {
    const { runtime, commandOf, privately } = setup();
    const { commandService, configStore, activity } = runtime;
    configStore.setOverride({ groupId: "g1", keywords: ["甲", "乙"], allowYears: ["22"] });
    const run = (text: string | undefined, groupId: string | undefined = "g1") =>
      commandService.handle(groupId, "root", text!);
    const press = async (data: string, expected: string) => {
      expect(commandOf(data)).toBe(expected);
      const result = await run(expected);
      expect(result.ok, `${expected} → ${result.text}`).toBe(true);
      return result;
    };

    await press("cb:menu:open:main", "/menu");
    await press("cb:menu:open:admin", "/menu admin");
    await press("cb:help:topic:rules", "/help rules");
    await press("cb:help:list", "/help all");
    await press("cb:pending:page:g1:1", "/pending");
    await press("cb:status:proc", "/status proc");
    await press("cb:status:view:g1", "/status");
    await press("cb:audit:page:g1:20:2", "/audit 20 +2");
    await press("cb:notify:view", "/notify");
    await press("cb:notify:set:join:g1:on", "/notify on join");
    expect(runtime.notifications.isSubscribed("root", "g1", "join")).toBe(true);
    await press("cb:notify:set:join:__all__:off", "/notify off join 全部");

    await press("cb:rules:view:g1", "/rules");
    await press("cb:rules:all", "/rules all");
    await press("cb:rules:overrides:1", "/rules overrides");
    await press("cb:rules:panelPage:g1:roster:1:deny", "/rules panel roster deny");
    await press("cb:rules:panel:__default__:guard", "/rules panel all guard");
    await press("cb:rules:toggle:g1:autoApprove:on:more", "/rules set autoApprove on");
    await press("cb:rules:rosterToggle:g1:allowYears:allow:23:1", "/rules set allowYears 22,23");
    expect(configStore.get("g1").allowYears).toEqual(["22", "23"]);
    const before = configStore.get("g1").punishActions.kick;
    await run(commandOf("cb:rules:punishToggle:g1:kick"));
    expect(configStore.get("g1").punishActions.kick).toBe(!before);

    const second = configStore.get("g1").keywords[1];
    const deleted = await press("cb:rules:delKeyword:g1:1:1", "/rules del keyword #2");
    expect(configStore.get("g1").keywords).not.toContain(second);
    expect(deleted.rich?.markdown).not.toContain(second);
    await press("cb:rules:clearKeyword:g1", "/rules set keywords clear");
    expect(configStore.get("g1").keywords).toEqual([]);
    await press("cb:rules:clearList:g1:userWhitelist", "/rules set userWhitelist clear");
    await press("cb:rules:resetPage:g1:roster:all:1:allow", "/rules reset roster");
    expect(configStore.get("g1").allowYears).toEqual([]);
    await press("cb:rules:resetAll:g1:1", "/rules reset 全部");
    expect(configStore.overriddenFields("g1").size).toBe(0);
    expect(privately("cb:rules:resetPage:g1:more:enabled:1:allow")).toBe(
      "/rules reset 654321 more",
    );
    expect((await commandService.handle(undefined, "root", "/rules reset 654321 more")).ok).toBe(true);
    // 拼错的子卡不能落到默认子卡上
    expect((await run("/rules reset 不存在")).ok).toBe(false);
    expect((await run("/rules reset all")).ok).toBe(false);

    await run("/blacklist add 10002");
    await press("cb:blacklist:scope:group:g1:1", "/blacklist list");
    await press("cb:blacklist:scope:global::1", "/blacklist list 全局");
    await press("cb:blacklist:del:group:g1:bad:1", "/blacklist del 10002");

    const { code } = activity.createActivity({ groupId: "g1", title: "晚会", createdBy: "root" });
    await press(`cb:activity:manage:#${code}`, `/activity manage #${code}`);
    await press(`cb:activity:preview:#${code}`, `/activity preview #${code}`);
    await press(`cb:activity:set:#${code}:capacity:20`, `/activity set #${code} capacity 20`);
    await press(`cb:activity:year:#${code}:allow:1:23`, `/activity set #${code} allowYears 23`);
    await press(`cb:activity:year:#${code}:allow:1:23`, `/activity set #${code} allowYears clear`);
    await press(`cb:activity:signups:#${code}:1:full`, `/activity signups #${code} full`);
    await press(`cb:activity:status:#${code}:open`, `/activity open #${code}`);
    await press(`cb:activity:page:g1:1`, "/activity list");
    await press(`cb:activity:cancel:#${code}`, `/activity cancel #${code}`);
  });

  it("其余指令的写法", () => {
    const { commandOf, privately } = setup();
    expect(commandOf("cb:punish:setmute:A:600")).toBe("/punish mute #A 600");
    expect(commandOf("cb:punish:mute:A")).toBe("/punish mute #A ");
    expect(commandOf("cb:punish:blacklist:A:global")).toBe("/punish blacklist #A 全局");
    expect(commandOf("cb:poll:end:A")).toBe("/vote end #A");
    expect(privately("cb:form:stop:A")).toBe("/form close #A");
    expect(privately("cb:form:withdraw:A")).toBe("/form withdraw #A");
    expect(privately("cb:feedback:withdraw:A")).toBe("/report withdraw #A");
    expect(privately("cb:restart:go")).toBe("/restart now");
    expect(privately("cb:deploy:rollback")).toBe("/restart rollback");
    expect(privately("cb:stop:go")).toBe("/stop now");
    expect(privately("cb:migrate:run")).toBe("/migrate run");
  });

  it("填入的拉黑指令未填写理由时，来由记成处罚短码", async () => {
    const { runtime, commandOf } = setup();
    const record = await runtime.punishments.create({
      groupId: "g1",
      userId: "bad",
      ruleReason: "刷屏",
      actions: { recalled: true, muted: false, muteDurationSeconds: 0, kicked: false, blacklist: "" },
    });
    const command = commandOf(`cb:punish:blacklist:${record.recordId}:group`)!;
    await runtime.commandService.handle("g1", "root", command);
    expect(runtime.blacklist.hitFor("g1", "bad")?.reason).toBe(`处罚 #${record.recordId}`);
  });
});
