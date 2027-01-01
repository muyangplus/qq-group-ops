import { describe, expect, it } from "vitest";

import { createAdminApiBackend } from "../src/adminApi/backend.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { SqlPrivateFaqRepository } from "../src/modules/faq/faqRepository.js";
import {
  MAX_FAQS,
  PrivateFaqService,
  type PrivateFaqInput,
} from "../src/modules/faq/faqService.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { PermissionService } from "../src/modules/permissions/permissions.js";
import { GroupConfigStore } from "../src/modules/rules/groupConfig.js";
import { FakeQueryable } from "./helpers/fakeQueryable.js";
import { createPersistentRuntime } from "./helpers/persistenceRuntime.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

function faq(
  question: string,
  keywords: string[] = [],
  extra: Partial<PrivateFaqInput> = {},
): PrivateFaqInput {
  return { question, keywords, answer: `${question}的回答`, enabled: true, ...extra };
}

function serviceWith(...inputs: PrivateFaqInput[]): PrivateFaqService {
  const service = new PrivateFaqService();
  for (const input of inputs) {
    service.create(input, "boss");
  }
  return service;
}

function questions(service: PrivateFaqService, message: string): string[] {
  return service.match(message).map((item) => item.question);
}

describe("私信问答：匹配", () => {
  it("整句就是问题时直接命中，不看标点、空格和大小写", () => {
    const service = serviceWith(faq("如何报名？"), faq("如何用 VPN", ["校外访问"]));
    expect(questions(service, " 如何 报名 ")).toEqual(["如何报名？"]);
    expect(questions(service, "如何用vpn!")).toEqual(["如何用 VPN"]);
  });

  it("提问里出现关键词就命中，没出现就不回", () => {
    const service = serviceWith(faq("如何报名", ["报名"]));
    expect(questions(service, "请问在哪里报名呀")).toEqual(["如何报名"]);
    expect(questions(service, "今天天气不错")).toEqual([]);
    expect(questions(service, "？？？")).toEqual([]);
  });

  it("关键词更长的更具体；一样长时都给出来", () => {
    const service = serviceWith(
      faq("如何报名", ["报名"]),
      faq("报名费多少", ["报名费"]),
      faq("在哪交材料", ["材料"]),
    );
    expect(questions(service, "报名费要多少")).toEqual(["报名费多少"]);
    expect(questions(service, "报名要什么材料")).toEqual(["如何报名", "在哪交材料"]);
  });

  it("短字母关键词按整词匹配", () => {
    const service = serviceWith(faq("AD 是什么", ["ad"]));
    expect(questions(service, "download 不了")).toEqual([]);
    expect(questions(service, "AD 如何弄")).toEqual(["AD 是什么"]);
  });

  it("停用的不参与匹配", () => {
    const service = serviceWith(faq("如何报名", ["报名"], { enabled: false }));
    expect(questions(service, "报名")).toEqual([]);
  });
});

describe("私信问答：校验", () => {
  it("问题重复、关键词太短、内容为空都给中文原因", () => {
    const service = serviceWith(faq("如何报名"));
    expect(() => service.create(faq("如何报名？"), "boss")).toThrow("已存在");
    expect(() => service.create(faq("别的", ["报"]), "boss")).toThrow("过短");
    expect(() => service.create(faq("别的", [], { answer: " \n" }), "boss")).toThrow(
      "回答不能为空",
    );
    expect(() => service.create(faq("？"), "boss")).toThrow("问题不能为空");
    expect(service.list()).toHaveLength(1);
  });

  it("关键词去重；改自己不算重复；条数封顶", () => {
    const service = serviceWith(faq("问题0", ["VPN", "vpn ", ""]));
    const [first] = service.list();
    expect(first?.keywords).toEqual(["VPN"]);
    expect(
      service.update(first!.id, { question: "问题 0" }, "boss")?.question,
    ).toBe("问题 0");
    for (let index = 1; index < MAX_FAQS; index += 1) {
      service.create(faq(`问题${index}`), "boss");
    }
    expect(() => service.create(faq("多出来的"), "boss")).toThrow(`${MAX_FAQS}`);
  });
});

describe("私信问答：落库", () => {
  for (const { name, create } of TEST_DATABASES) {
    it(`${name}：增改删重启后还在`, async () => {
      const database = await create();
      try {
        const repository = new SqlPrivateFaqRepository(database.queryable);
        const queue = new WriteQueue();
        const service = new PrivateFaqService({ repository, queue });
        const kept = service.create(faq("留下的", ["关键词"]), "boss");
        const gone = service.create(faq("删除的"), "boss");
        service.update(kept.id, { enabled: false }, "boss2");
        service.remove(gone.id);
        await queue.flush();
        expect(queue.failures).toBe(0);

        const restarted = new PrivateFaqService({ repository });
        await restarted.load();
        expect(restarted.list()).toEqual(service.list());
        expect(restarted.list()[0]).toMatchObject({
          keywords: ["关键词"],
          enabled: false,
          updatedBy: "boss2",
        });
      } finally {
        await database.cleanup();
      }
    });
  }
});

describe("私信问答：真实装配", () => {
  function runtimeWith(...inputs: PrivateFaqInput[]) {
    const runtime = createPersistentRuntime(new FakeQueryable());
    for (const input of inputs) {
      runtime.privateFaq.create(input, "root");
    }
    return runtime;
  }
  const ask = (content: string) => ({
    type: "private_message" as const,
    userId: "member",
    messageId: "m1",
    content,
  });

  it("私信提问回答案；没匹配时和原来一样不回", async () => {
    const { router } = runtimeWith(faq("如何报名", ["报名"]));
    const hit = await router.handle(ask("在哪报名"));
    expect(hit.rich?.markdown).toContain("如何报名的回答");
    expect(await router.handle(ask("你好"))).toMatchObject({ text: "" });
    expect((await router.handle(ask("你好"))).rich).toBeUndefined();
  });

  it("指令优先于问答", async () => {
    const { router } = runtimeWith(faq("如何看帮助", ["help"]));
    const result = await router.handle(ask("/help"));
    expect(result.text).not.toContain("如何看帮助的回答");
  });

  it("群内成员提问不回应", async () => {
    const { router } = runtimeWith(faq("如何报名", ["报名"]));
    const result = await router.handle({
      type: "group_message",
      groupId: "g1",
      userId: "member",
      messageId: "m1",
      content: "如何报名",
    });
    expect(result.kind).toBe("message");
    expect(result.rich).toBeUndefined();
  });

  it("/faq 列出问答并翻页，点击序号查看回答，停用后点旧卡片回列表", async () => {
    const runtime = runtimeWith(
      ...Array.from({ length: 12 }, (_, index) => faq(`问题${index + 1}`)),
    );
    const { commandService, privateFaq } = runtime;
    const list = await commandService.handle(undefined, "member", "/faq");
    expect(list.text).toContain("常见问答（1/2）");
    expect(list.text).toContain("10. 问题10");
    expect(list.text).not.toContain("问题11");

    const render = async (action: string, arg: string) =>
      commandService.callbackRenderers().get("faq")!(
        { namespace: "faq", action, args: [arg] },
        { type: "interaction", interactionId: "i", interactionType: 11, userId: "member" } as never,
      );
    expect((await render("page", "2"))?.markdown).toContain("11. 问题11");
    const { id } = privateFaq.list()[0]!;
    expect((await render("show", id))?.markdown).toContain("问题1的回答");
    privateFaq.update(id, { enabled: false }, "root");
    expect((await render("show", id))?.markdown).not.toContain("问题1的回答");
  });

  it("有问答时私信菜单才出现入口，群内不出现", () => {
    const { commandService, privateFaq } = runtimeWith();
    const menu = (groupId?: string) =>
      JSON.stringify(commandService.mainMenu(groupId, "member").keyboard);
    expect(menu()).not.toContain("常见问答");
    privateFaq.create(faq("如何报名"), "root");
    expect(menu()).toContain("常见问答");
    expect(menu("g1")).not.toContain("常见问答");
  });
});

describe("私信问答：管理后台", () => {
  function harness() {
    const auditLog = new AuditLogStore();
    const joinAudit = new JoinAuditService(auditLog);
    const configStore = new GroupConfigStore();
    const backend = createAdminApiBackend({
      permissions: new PermissionService({ superAdminIds: new Set(["boss"]) }),
      auditLog,
      joinAudit,
      joinApproval: new JoinApprovalService(
        new FakeQQOfficialAPI(),
        joinAudit,
        configStore,
      ),
      configStore,
      activity: new ActivityService(),
      activityExport: new ActivityExportService({
        profiles: { get: () => undefined },
      }),
      privateFaq: new PrivateFaqService(),
      mode: "fake",
    });
    return { backend, auditLog };
  }

  it("增、改、停用、删均写入审计，审计里没有回答全文", async () => {
    const { backend, auditLog } = harness();
    const created = await backend.createFaq({
      ...faq("如何报名", ["报名"], { answer: "回答全文" }),
      keywords: ["报名"],
      actorId: "boss",
    });
    const { id } = created.faqs[0]!;
    const edited = await backend.updateFaq({ id, answer: "新回答", actorId: "boss" });
    // 没传的字段保持原样
    expect(edited.faqs[0]).toMatchObject({ answer: "新回答", keywords: ["报名"] });
    expect((await backend.updateFaq({ id, enabled: false, actorId: "boss" })).message).toContain(
      "停用",
    );
    expect((await backend.removeFaq({ id, actorId: "boss" })).faqs).toEqual([]);
    const reasons = auditLog.all().map((item) => item.reason);
    expect(reasons).toHaveLength(4);
    expect(reasons.join()).not.toContain("回答");
  });

  it("不是全局超管 403，不存在 404，内容不合规 400", async () => {
    const { backend } = harness();
    await expect(
      backend.createFaq({ ...faq("x问题"), keywords: [], actorId: "admin" }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      backend.updateFaq({ id: "nope", enabled: true, actorId: "boss" }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      backend.createFaq({ ...faq("x问题"), keywords: ["一"], actorId: "boss" }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
