import { describe, expect, it } from "vitest";

import { createRuntime } from "../src/app/runtime.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import {
  QQOfficialAPIError,
  QQOfficialClient,
  type AsyncTransport,
  type HttpResponse,
  type PrivateMenuItem,
} from "../src/infra/qq/qqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";
import { AdminApiRequestError } from "../src/adminApi/errors.js";
import { createBackendContext } from "../src/adminApi/backend/context.js";
import { createPrivateBackend } from "../src/adminApi/backend/private.js";
import { PRIVATE_MENU, PrivateMenuService } from "../src/modules/guide/privateMenu.js";
import type { GroupSetting } from "../src/modules/rules/groupSettingsRepository.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { FakeGroupSettingsRepository } from "./helpers/fakeGroupConfigRepositories.js";

const OTHERS: PrivateMenuItem[] = [
  { name: "官网", type: "link", link: "https://example.com" },
  { name: "提醒", type: "switch", switch: { switch_id: "s1", default: true } },
];

function setup() {
  const api = new FakeQQOfficialAPI();
  const repository = new FakeGroupSettingsRepository();
  return { api, repository, service: new PrivateMenuService({ api, repository }) };
}

/** 官方按「汉字 2、其它 1」算长度。 */
const width = (text: string): number =>
  [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x7f ? 2 : 1), 0);

describe("私信菜单的内容", () => {
  it("名字长度和数量不超过官方上限", () => {
    expect(PRIVATE_MENU.length).toBeLessThanOrEqual(10);
    for (const item of PRIVATE_MENU) {
      expect(width(item.name), item.name).toBeLessThanOrEqual(10);
      expect(item.sub_menu_items?.length ?? 0).toBeLessThanOrEqual(5);
      for (const child of item.sub_menu_items ?? []) {
        expect(width(child.name), child.name).toBeLessThanOrEqual(14);
      }
    }
  });

  it("每条指令普通成员在私信中都有回应，不是未知指令", async () => {
    const runtime = createRuntime(loadSettings({ DATABASE_URL: "memory" }));
    runtime.identityMap.bindUser("member", "10001");
    const commands = PRIVATE_MENU.flatMap((item) => item.sub_menu_items ?? [item] as never).map(
      (item) => (item.send_message ?? "").trim(),
    );
    for (const command of commands) {
      const result = await runtime.commandService.handle(undefined, "member", command);
      expect(result.text, command).not.toMatch(/未知|权限不足|需要在群内/u);
      expect(result.text.length, command).toBeGreaterThan(0);
    }
  });
});

describe("PrivateMenuService", () => {
  it("没有菜单时启用，再停用就清空；重复启用不再写", async () => {
    const { api, service } = setup();
    expect((await service.status()).state).toBe("off");
    expect(api.privateMenuWrites).toEqual([]);
    expect((await service.enable(false)).state).toBe("on");
    await service.enable(false);
    expect(api.privateMenuWrites).toHaveLength(1);
    expect((await service.status()).state).toBe("on");
    expect((await service.disable()).state).toBe("off");
    expect(api.privateMenu).toEqual([]);
  });

  it("QQ 多返回空字段时仍认得出是我们的菜单", async () => {
    const { api, service } = setup();
    await service.enable(false);
    api.privateMenu = api.privateMenu.map((item) => ({
      link: "",
      sub_menu_items: [],
      ...item,
    }));
    expect((await service.status()).state).toBe("on");
  });

  it("别处配的菜单：没确认不覆盖；确认后存起来，重启后停用也能恢复", async () => {
    const { api, repository, service } = setup();
    api.privateMenu = structuredClone(OTHERS);
    await expect(service.enable(false)).rejects.toThrow("其他来源配置的菜单");
    expect(api.privateMenuWrites).toEqual([]);
    expect((await service.enable(true)).previous).toEqual(OTHERS);

    const restarted = new PrivateMenuService({ api, repository });
    expect((await restarted.status()).previous).toEqual(OTHERS);
    expect((await restarted.disable()).state).toBe("other");
    expect(api.privateMenu).toEqual(OTHERS);
  });

  it("升级已修改菜单：认得旧的是自己的，更新时不把它当成别人的存起来", async () => {
    const { api, repository } = setup();
    const old: PrivateMenuItem[] = [
      { name: "旧菜单", type: "send_message", send_message: "/menu" },
    ];
    api.privateMenu = structuredClone(old);
    await repository.save({
      groupId: "__default__",
      key: "privateMenu",
      value: JSON.stringify({ applied: old, previous: OTHERS }),
    } satisfies GroupSetting);
    const service = new PrivateMenuService({ api, repository });
    expect((await service.status()).state).toBe("outdated");
    expect((await service.enable(false)).previous).toEqual(OTHERS);
  });

  it("写失败：菜单没变，原来的那份还在，重试照常", async () => {
    const { api, service } = setup();
    api.privateMenu = structuredClone(OTHERS);
    api.privateMenuError = new Error("boom");
    await expect(service.enable(true)).rejects.toThrow("boom");
    expect((await service.status()).state).toBe("other");
    api.privateMenuError = undefined;
    expect((await service.enable(true)).previous).toEqual(OTHERS);
  });

  it("启用后又在别处改过：停用时不动它", async () => {
    const { api, service } = setup();
    await service.enable(false);
    api.privateMenu = structuredClone(OTHERS);
    await expect(service.disable()).rejects.toThrow("其他位置修改");
    expect(api.privateMenu).toEqual(OTHERS);
  });
});

it("启动不读也不写菜单", async () => {
  const runtime = createRuntime(
    loadSettings({ DATABASE_URL: "memory", ADMIN_USER_IDS: "root" }),
  );
  await runtime.load();
  expect((runtime.api as FakeQQOfficialAPI).privateMenuWrites).toEqual([]);
});

describe("私信菜单：管理后台", () => {
  function backend() {
    const { api, service } = setup();
    const auditLog = new AuditLogStore();
    const ctx = createBackendContext({
      permissions: new PermissionService({ superAdminIds: new Set(["boss"]) }),
      auditLog,
      privateMenu: service,
    } as never);
    return { api, auditLog, routes: createPrivateBackend(ctx) };
  }

  it("启用和停用写审计，回执带最新状态", async () => {
    const { auditLog, routes } = backend();
    const before = await routes.privateMenu!();
    expect(before).toMatchObject({ state: "off", current: [], restores: false });
    expect(before.ours[0]).toEqual({ name: "活动", action: "/activity" });
    const on = await routes.enablePrivateMenu({ replace: false, actorId: "boss" });
    expect(on.menu.state).toBe("on");
    expect((await routes.disablePrivateMenu({ actorId: "boss" })).menu.state).toBe("off");
    expect(auditLog.all().map((item) => item.action).sort()).toEqual([
      "admin_api:private_menu_disable",
      "admin_api:private_menu_enable",
    ]);
  });

  it("不是全局超管 403；要先确认覆盖 409", async () => {
    const { api, routes } = backend();
    api.privateMenu = structuredClone(OTHERS);
    await expect(
      routes.enablePrivateMenu({ replace: true, actorId: "admin" }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      routes.enablePrivateMenu({ replace: false, actorId: "boss" }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(api.privateMenuWrites).toEqual([]);
  });

  it("QQ 不接受时说原因，不写成功审计", async () => {
    const { api, auditLog, routes } = backend();
    const failWith = async (error: Error): Promise<AdminApiRequestError> => {
      api.privateMenuError = error;
      return routes
        .enablePrivateMenu({ replace: false, actorId: "boss" })
        .then(() => expect.unreachable(), (caught: AdminApiRequestError) => caught);
    };
    const denied = await failWith(
      new QQOfficialAPIError(400, "no permission", {}, { errorCode: 11253 }),
    );
    expect(denied.statusCode).toBe(424);
    expect(denied.message).toContain("未为该机器人开通");
    expect((await failWith(new QQOfficialAPIError(400, "内容违规"))).message).toBe(
      "QQ 未接受：内容违规",
    );
    expect(auditLog.all()).toEqual([]);
  });
});

describe("QQOfficialClient 私信菜单", () => {
  function client(response: Partial<HttpResponse>) {
    const calls: unknown[] = [];
    const transport: AsyncTransport = {
      request: async (method, url, _headers, json) => {
        calls.push({ method, url, json });
        return { statusCode: 200, jsonData: {}, text: "", ...response };
      },
      aclose: async () => undefined,
    };
    return { calls, api: new QQOfficialClient("app", "secret", { transport, token: "tok" }) };
  }

  it("PUT /v2/menu 整份写入", async () => {
    const { calls, api } = client({ jsonData: { version: 1 } });
    await api.setPrivateMenu(OTHERS);
    expect(calls).toEqual([
      {
        method: "PUT",
        url: "https://api.bot.qq.com/v2/menu",
        json: { menu: { items: OTHERS } },
      },
    ]);
  });

  it("GET /v2/menu：未配过时当成空菜单", async () => {
    expect(await client({ jsonData: { version: 0 } }).api.getPrivateMenu()).toEqual([]);
    expect(await client({ jsonData: { menu: {} } }).api.getPrivateMenu()).toEqual([]);
    expect(
      await client({ jsonData: { menu: { items: OTHERS }, version: 1 } }).api.getPrivateMenu(),
    ).toEqual(OTHERS);
  });
});
