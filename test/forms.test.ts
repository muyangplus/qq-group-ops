import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAdminApiBackend } from "../src/adminApi/backend.js";
import { CommandService } from "../src/app/commandService.js";
import { CallbackRouter } from "../src/bot/callbackRouter.js";
import { RichMessageSender } from "../src/bot/richMessages.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import type { KeyboardPayload } from "../src/infra/qq/qqOfficialTypes.js";
import { ActivityService } from "../src/modules/activity/activity.js";
import { ActivityExportService } from "../src/modules/activity/activityExport.js";
import { checkForm, parseFormDraft, type CollectForm } from "../src/modules/forms/form.js";
import { SqlFormRepository } from "../src/modules/forms/formRepository.js";
import { FormService } from "../src/modules/forms/formService.js";
import { SqlPrivacyRepository } from "../src/modules/privacy/privacyRepository.js";
import {
  api,
  auditLog,
  configStore,
  identityMap,
  joinApproval,
  joinAudit,
  joinSync,
  notifications,
  permissions,
  privateText,
} from "./helpers/commandHarness.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

const NEW = "/form new 班服登记 | 尺码=S/M/L；备注（选填）；姓名";
const DAY_MS = 86_400_000;

let now: Date;
let forms: FormService;
let service: CommandService;
let router: CallbackRouter;

function build(repository?: SqlFormRepository, queue?: WriteQueue): void {
  const sender = new RichMessageSender(api);
  forms = new FormService({
    repository,
    queue,
    sender,
    audit: auditLog,
    retentionDays: () => 90,
    now: () => now,
  });
  service = new CommandService({
    permissions,
    joinAudit,
    configStore,
    joinApproval,
    joinSync,
    auditLog,
    identityMap,
    notifications,
    forms,
    richMessages: sender,
  });
  router = new CallbackRouter({
    api,
    sender,
    renderers: service.callbackRenderers(),
    deciders: service.callbackDeciders(),
  });
}

beforeEach(() => {
  now = new Date();
  build();
});

async function create(text = NEW): Promise<CollectForm> {
  const result = await service.handle("g1", "admin", text);
  expect(result.ok, result.text).toBe(true);
  return forms.list("g1")[0]!;
}

async function click(
  buttonData: string,
  userId: string,
  groupId?: string,
): Promise<void> {
  await router.handle({
    type: "interaction",
    interactionId: "i",
    interactionType: 11,
    groupId,
    userId,
    buttonData,
  });
}

/** 从最近一张私信卡片里取按钮数据。 */
function buttonOf(userId: string, label: string): string {
  const message = api.sentPrivateMessages
    .filter((item) => item.userOpenid === userId)
    .at(-1);
  const keyboard = message?.["keyboard"] as KeyboardPayload | undefined;
  const buttons = keyboard?.content.rows.flatMap((row) => row.buttons);
  return String(buttons?.find((button) => button.label === label)?.action.data);
}

const backend = () =>
  createAdminApiBackend({
    permissions,
    auditLog,
    joinAudit,
    joinApproval,
    configStore,
    activity: new ActivityService(),
    activityExport: new ActivityExportService({ profiles: { get: () => undefined } }),
    forms,
  });

describe("收集表 · 新建与发送到群", () => {
  it("新建后不自动发群，点击「发送到群」才发", async () => {
    const { code } = await create();
    expect(api.sentMessages).toHaveLength(0);

    await click(`cb:form:send:${code}`, "admin");
    expect(String(api.sentMessages[0]?.markdown)).toContain("**班服登记**");
    expect(String(api.sentMessages[0]?.markdown)).not.toContain("尺码");
    expect(auditLog.all().map(({ action }) => action)).toEqual([
      "form_create",
      "form_send",
    ]);
  });

  it("审核员和成员不能新建、查看、发送或停止", async () => {
    const { code } = await create();
    for (const userId of ["mod", "member"]) {
      expect((await service.handle("g1", userId, NEW)).text).toContain("权限不足");
      for (const action of ["show", "send", "close"]) {
        const result = await service.handle(undefined, userId, `/form ${action} #${code}`);
        expect(result.ok).toBe(false);
        expect(result.text).toContain("权限不足");
      }
      await click(`cb:form:stop:${code}`, userId);
      await click(`cb:form:send:${code}`, userId);
    }
    expect(forms.isOpen(forms.find(code)!)).toBe(true);
    expect(api.sentMessages).toHaveLength(0);
  });

  it("没发出去时说明原因", async () => {
    const form = await create();
    api.sendGroupMessage = async () => {
      throw new Error("主动消息失败");
    };
    expect(await forms.send(form, "admin")).toMatchObject({ ok: false });
  });

  it("一个群同时最多收 10 张", async () => {
    for (let index = 0; index < 10; index += 1) {
      await create();
    }
    const result = await service.handle("g1", "admin", NEW);
    expect(result.text).toContain("请先停止其中一张");
  });
});

describe("收集表 · 填写", () => {
  it("群内点击「填写」，逐题在私信中回答，答完才算交", async () => {
    const { code } = await create();
    await click(`cb:form:open:${code}`, "u1", "g1");
    expect(api.sentMessages).toHaveLength(0);
    expect(privateText("u1")).toContain("本群群管理员和全局超管可查看你填写的内容");
    expect(privateText("u1")).toContain("90 天后自动删除");

    await click(buttonOf("u1", "M"), "u1");
    expect(privateText("u1")).toContain("备注");
    expect(forms.countOf(code)).toBe(0);
    await click(buttonOf("u1", "跳过"), "u1");
    const done = await service.handle(undefined, "u1", `/form answer #${code} 3 张 三`);

    expect(done.text).toContain("已提交");
    expect(forms.submissionBy(code, "u1")?.answers).toEqual([
      { question: "尺码", answer: "M" },
      { question: "备注", answer: "" },
      { question: "姓名", answer: "张 三" },
    ]);
  });

  it("重填会覆盖，撤回会删除；停止后只能撤回", async () => {
    const { code } = await create("/form new 登记 | 尺码=S/M/L");
    await service.handle(undefined, "u1", `/form answer #${code} 1 S`);
    await click(`cb:form:open:${code}`, "u1");
    expect(privateText("u1")).toContain("你已填写该收集表");
    await click(buttonOf("u1", "重新填写"), "u1");
    await click(buttonOf("u1", "L"), "u1");
    expect(forms.countOf(code)).toBe(1);
    expect(forms.submissionBy(code, "u1")?.answers[0]?.answer).toBe("L");

    await service.handle(undefined, "admin", `/form close #${code}`);
    const late = await service.handle(undefined, "u2", `/form answer #${code} 1 S`);
    expect(late.text).toContain("已停止收集");
    await click(`cb:form:again:${code}`, "u1");
    expect(privateText("u1")).toContain("已停止收集");
    await click(`cb:form:withdraw:${code}`, "u1");
    expect(forms.countOf(code)).toBe(0);
  });

  it("到截止时间就不再收", async () => {
    const { code } = await create("/form new 登记 | 尺码=S/M | 截止 2小时");
    now = new Date(now.getTime() + 2 * 60 * 60_000);
    await service.handle(undefined, "u1", `/form answer #${code} 1 S`);
    expect(forms.countOf(code)).toBe(0);
  });

  it("改过题目后，旧按钮的答案不收，按新题目重新问", async () => {
    const form = await create("/form new 登记 | 尺码=S/M");
    await click(`cb:form:open:${form.code}`, "u1");
    const old = buttonOf("u1", "S");
    forms.update(
      form,
      { title: "登记", intro: "", questions: "颜色=S/M", endsAt: form.endsAt },
      "admin",
    );
    await click(old, "u1");
    expect(forms.countOf(form.code)).toBe(0);
    expect(privateText("u1")).toContain("颜色");
  });

  it("私信无法发送时，群内的提示不带题目和答案", async () => {
    const { code } = await create();
    api.sendPrivateMessage = async () => {
      throw new Error("not friend");
    };
    await click(`cb:form:open:${code}`, "u1", "g1");
    const text = JSON.stringify(api.sentMessages);
    expect(text).toContain("私");
    expect(text).not.toContain("尺码");
  });

  it("普通成员私信 /form 看自定义过的，不会看到群内有哪些表", async () => {
    const { code } = await create("/form new 登记 | 尺码=S/M");
    expect((await service.handle(undefined, "u1", "/form")).text).not.toContain(code);
    await service.handle(undefined, "u1", `/form answer #${code} 1 S`);
    expect((await service.handle(undefined, "u1", "/form")).text).toContain(code);
  });
});

describe("收集表 · 输入校验", () => {
  const draft = (text: string) => checkForm(parseFormDraft(text, now), now);

  it.each([
    [" | 尺码", "标题"],
    ["登记", "题"],
    ["登记 | 身份证号", "身份证"],
    ["登记 | 银行卡", "银行卡"],
    ["登记 | 尺码 | 截止 明天", "格式为距当前的时长"],
    ["登记 | 尺码 | 截止 1分钟", "5 分钟到 180 天"],
    ["登记 | 尺码 | 颜色", "分号"],
  ])("%s → 报错", (text, message) => {
    expect(() => draft(text)).toThrow(message);
  });

  it("默认收 7 天，最多 10 道题", () => {
    const ten = Array.from({ length: 10 }, (_, index) => `题${index}`);
    const form = draft(`登记｜${ten.join("；")}`);
    expect(form.questions).toHaveLength(10);
    expect(form.endsAt.getTime() - now.getTime()).toBe(7 * DAY_MS);
    expect(() => draft(`登记 | ${[...ten, "多一题"].join("；")}`)).toThrow("10");
  });
});

describe("收集表 · 后台", () => {
  async function filled(): Promise<string> {
    const { code } = await create("/form new 登记 | 尺码=S/M；姓名");
    await service.handle(undefined, "member", `/form answer #${code} 1 S`);
    await service.handle(undefined, "member", `/form answer #${code} 2 =cmd()`);
    return code;
  }

  it("导出默认不带填写人和填空内容；完整导出防公式，都记审计", async () => {
    const code = await filled();
    const masked = await backend().exportFormCsv({ code, full: false, actorId: "admin" });
    expect(masked.csv).toContain("S,已填");
    expect(masked.csv).not.toMatch(/填写人|member|cmd/u);

    const full = await backend().exportFormCsv({ code, full: true, actorId: "admin" });
    expect(full.csv).toContain("填写人");
    expect(full.csv).toContain("'=cmd()");
    expect(
      auditLog.all().filter(({ action }) => action === "admin_api:form_export"),
    ).toHaveLength(2);
  });

  it("审核员不能新建、修改、导出、发送、停止、删除", async () => {
    const code = await filled();
    const api = backend();
    const actorId = "mod";
    const input = { title: "登记", intro: "", questions: "甲", endsAt: new Date(now.getTime() + DAY_MS) };
    for (const run of [
      () => api.createForm({ ...input, groupId: "g1", actorId }),
      () => api.updateForm({ ...input, code, actorId }),
      () => api.exportFormCsv({ code, full: true, actorId }),
      () => api.sendForm({ code, actorId }),
      () => api.closeForm({ code, actorId }),
      () => api.removeForm({ code, actorId }),
    ]) {
      await expect(run()).rejects.toThrow("权限不足");
    }
    expect(forms.countOf(code)).toBe(1);
  });

  it("改题目后旧答案留一列；改截止时间能重新开始收；删除连同内容", async () => {
    const code = await filled();
    const api = backend();
    await api.closeForm({ code, actorId: "admin" });
    const updated = await api.updateForm({
      code,
      title: "登记",
      intro: "",
      questions: "尺码=S/M；手机",
      endsAt: new Date(now.getTime() + DAY_MS),
      actorId: "admin",
    });
    expect(updated.form.open).toBe(true);
    const detail = await api.form!(code);
    expect(detail?.columns).toEqual(["尺码", "手机", "姓名"]);
    expect(detail?.submissions[0]?.answers).toEqual(["S", "", "=cmd()"]);
    const masked = await api.exportFormCsv({ code, full: false, actorId: "admin" });
    expect(masked.csv).not.toContain("cmd");

    await api.removeForm({ code, actorId: "admin" });
    expect(await api.form!(code)).toBeUndefined();
  });
});

for (const { name, create: createDatabase } of TEST_DATABASES) {
  describe(`收集表持久化 · ${name}`, () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    beforeEach(async () => {
      database = await createDatabase();
    });
    afterEach(() => database.cleanup());

    it("重启后不丢；停止后过了保留期连同内容一起清除", async () => {
      const queue = new WriteQueue();
      build(new SqlFormRepository(database.queryable), queue);
      const { code } = await create("/form new 登记 | 尺码=S/M | 截止 1天");
      await service.handle(undefined, "u1", `/form answer #${code} 1 S`);
      await service.handle(undefined, "u1", `/form answer #${code} 1 M`);
      await service.handle(undefined, "u2", `/form answer #${code} 1 M`);
      await service.handle(undefined, "u2", `/form withdraw #${code}`);
      await queue.flush();

      const repository = new SqlFormRepository(await database.restart());
      build(repository, queue);
      await forms.load();
      expect(forms.find(code)).toMatchObject({ title: "登记", groupId: "g1" });
      expect(forms.submissionsOf(code)).toHaveLength(1);

      expect(await forms.pruneOlderThan(now)).toBe(0);
      expect(await forms.pruneOlderThan(new Date(now.getTime() + 2 * DAY_MS))).toBe(1);
      expect(await repository.findForms()).toEqual([]);
      expect(await repository.findSubmissions()).toEqual([]);
      expect(queue.failures).toBe(0);
    });

    it("匿名化后未填写人和内容", async () => {
      const queue = new WriteQueue();
      const repository = new SqlFormRepository(database.queryable);
      build(repository, queue);
      const { code } = await create("/form new 登记 | 尺码=S/M");
      await service.handle(undefined, "u1", `/form answer #${code} 1 S`);
      await queue.flush();

      const privacy = new SqlPrivacyRepository(database.queryable);
      expect((await privacy.scan("u1")).formSubmissions).toBe(1);
      await privacy.anonymize("u1", "anon-1");
      expect(await repository.findSubmissions()).toMatchObject([
        { userId: "anon-1", answers: [] },
      ]);
    });
  });
}
