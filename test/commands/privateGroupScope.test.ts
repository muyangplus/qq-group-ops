import { describe, expect, it, vi } from "vitest";

import type { CommandResult } from "../../src/bot/commandKit.js";
import {
  api,
  identityMap,
  joinAudit,
  permissions,
  withProfiles,
  service,
} from "../helpers/commandHarness.js";

/** 私信里没写群号（ADR-0076）：只管一个群直接用，管多个群先选。 */

const buttonsOf = (result: CommandResult) =>
  (result.rich?.keyboard?.content.rows ?? []).flatMap((row) => row.buttons);

const buttonData = (result: CommandResult): string[] =>
  buttonsOf(result).map((button) => button.action.data);

function addGroups(count: number): void {
  for (let index = 2; index <= count; index += 1) {
    identityMap.bindGroup(`g${index}`, String(700000 + index));
  }
}

function addPending(groupId: string, count: number): void {
  for (let index = 0; index < count; index += 1) {
    joinAudit.submit(
      groupId,
      `applicant-${index}`,
      "测试",
      `${groupId}-r${index}`,
    );
  }
}

describe("私信中未填写群号", () => {
  it("只管一个群：查看类与操作类指令都直接用那个群", async () => {
    addPending("g1", 1);
    const pending = await service.handle(undefined, "mod", "/pending");
    expect(pending.ok).toBe(true);
    expect(pending.text).toContain("群：654321");
    expect(pending.text).toContain("共 1 条");

    const status = await service.handle(undefined, "mod", "/status");
    expect(status.text).toContain("本群：654321");
    const rules = await service.handle(undefined, "admin", "/rules");
    expect(rules.ok).toBe(true);
    expect(rules.text).toContain("654321");
    const punish = await service.handle(undefined, "mod", "/punish");
    expect(punish.ok).toBe(true);
    expect(punish.text).toContain("654321");
    const perm = await service.handle(undefined, "root", "/perm");
    expect(perm.text).toContain("群管理员（654321）");
    const sync = await service.handle(undefined, "mod", "/sync");
    expect(sync.text).toContain("已同步官方待审批申请");
  });

  it("管多个群：查看类出汇总，待审批多的排前面，按钮就是带群号的指令", async () => {
    addGroups(3);
    addPending("g1", 1);
    addPending("g3", 2);
    const pending = await service.handle(undefined, "root", "/pending");
    expect(pending.ok).toBe(true);
    expect(pending.text).toContain("待审批：共 3 条");
    expect(pending.text).toContain("1. 700003 · 2 条");
    expect(pending.text).toContain("2. 654321 · 1 条");
    expect(pending.text).toContain("3. 700002 · 0 条");
    expect(buttonData(pending)).toContain("cb:cmd:run:/pending 700003");

    const status = await service.handle(undefined, "root", "/status");
    expect(status.text).toContain("待审批 2 条");
    expect(buttonData(status)).toContain("cb:status:proc");
  });

  it("管多个群：操作类只出选群卡，不会替人执行", async () => {
    addGroups(2);
    const fetchList = vi.spyOn(api, "getJoinRequests");
    await service.handle(undefined, "root", "/sync");
    expect(fetchList).not.toHaveBeenCalled();
    for (const [text, data, expected = "654321"] of [
      ["/sync", "cb:cmd:run:/sync 654321"],
      ["/punish", "cb:cmd:run:/punish list 654321"],
      ["/perm", "cb:cmd:run:/perm list 654321"],
      ["/rules list", "cb:cmd:run:/rules list 654321"],
      // 夹具没装配导出服务：走到这一句就说明群已经认出来了
      ["/export", "cb:cmd:run:/export audit 654321", "导出服务未启用"],
    ] as const) {
      const result = await service.handle(undefined, "root", text);
      expect(buttonData(result), text).toContain(data);
      // 按钮里的指令确实能执行到那个群
      const opened = await service.handle(
        undefined,
        "root",
        data.slice("cb:cmd:run:".length),
      );
      expect(opened.text, text).toContain(expected);
    }
    expect(fetchList).toHaveBeenCalledTimes(1);
  });

  it("黑名单：审核员查看自己管的群，全局超管仍看全局", async () => {
    const own = await service.handle(undefined, "mod", "/blacklist");
    expect(own.ok).toBe(true);
    expect(own.text).toContain("本群 654321");

    addGroups(3);
    permissions.grantModerator("g2", "mod");
    const choose = await service.handle(undefined, "mod", "/blacklist");
    expect(buttonData(choose)).toContain("cb:cmd:run:/blacklist list 700002");
    expect(choose.text).not.toContain("700003");
    const opened = await service.handle(undefined, "mod", "/blacklist list 700002");
    expect(opened.text).toContain("本群 700002");
    const other = await service.handle(undefined, "mod", "/blacklist list 700003");
    expect(other.ok).toBe(false);
    expect(other.text).toContain("权限不足");

    const root = await service.handle(undefined, "root", "/blacklist");
    expect(root.text).toContain("全局（所有绑定群）");
    const denied = await service.handle(undefined, "mod", "/blacklist list 全局");
    expect(denied.text).toContain("权限不足");
  });

  it("只列够权限的群", async () => {
    addGroups(3);
    permissions.grantModerator("g2", "mod");
    const result = await service.handle(undefined, "mod", "/pending");
    expect(result.text).toContain("700002");
    expect(result.text).not.toContain("700003");
    // 导出要群管理员：审核员一个群都不够格，照旧提示
    const denied = await service.handle(undefined, "mod", "/export audit");
    expect(denied.ok).toBe(false);
    expect(denied.text).toContain("群号");
  });

  it("超过 8 个群时翻页，页码越界落到最后一页", async () => {
    addGroups(10);
    const first = await service.handle(undefined, "root", "/status");
    expect(first.text).toContain("共 10 个群 · 第 1 / 2 页");
    expect(buttonData(first)).toContain("cb:cmd:run:/status +2");
    const last = await service.handle(undefined, "root", "/status +9");
    expect(last.text).toContain("第 2 / 2 页");
    expect(buttonsOf(last).filter((item) => item.label.startsWith("进入"))).toHaveLength(2);
  });

  it("没绑过群号的群用短码进入，进去后的翻页、规则、状态按钮也能用", async () => {
    const { svc } = withProfiles();
    permissions.grantModerator("raw-group", "mod");
    addPending("raw-group", 4);
    const picker = await svc.handle(undefined, "mod", "/pending");
    expect(picker.text).not.toContain("raw-group");
    const data = buttonData(picker).find((item) => item.includes("/pending #"));
    expect(data).toBeDefined();
    const opened = await svc.handle(
      undefined,
      "mod",
      data!.slice("cb:cmd:run:".length),
    );
    expect(opened.text).toContain("共 4 条 · 第 1 / 2 页");
    expect(opened.text).toMatch(/下一页：\/pending #\w+ \+2/u);

    const renderers = svc.callbackRenderers();
    const click = (namespace: string, action: string, args: string[]) =>
      renderers.get(namespace)!(
        { namespace, action, args },
        { userId: "mod", groupId: undefined } as never,
      );
    expect((await click("pending", "page", ["raw-group", "2"]))?.text).toContain(
      "第 2 / 2 页",
    );
    expect((await click("status", "view", ["raw-group"]))?.text).toContain("运行状态");
    expect((await click("rules", "view", ["raw-group"]))?.text).toContain("本群覆盖");
  });

  it("超管裸发送 /rules 仍是全局规则，私信中多一个「选择群」", async () => {
    addGroups(2);
    const inPrivate = await service.handle(undefined, "root", "/rules");
    expect(inPrivate.text).toContain("全局规则");
    expect(buttonData(inPrivate)).toContain("cb:cmd:run:/rules list");
    // 全局子卡的「返回规则」回到全局规则，而不是报找不到群
    const back = await service.callbackRenderers().get("rules")!(
      { namespace: "rules", action: "view", args: ["__default__"] },
      { userId: "root", groupId: undefined } as never,
    );
    expect(back?.text).toContain("全局规则");
    const inGroup = await service.handle("g1", "root", "/rules all");
    expect(buttonData(inGroup)).not.toContain("cb:cmd:run:/rules list");
  });

  it("群内不受影响：不填群号就是本群", async () => {
    addGroups(3);
    const result = await service.handle("g1", "root", "/pending");
    expect(result.text).toContain("群 654321");
    expect(result.text).not.toContain("700002");
  });
});
