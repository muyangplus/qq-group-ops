import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { registerAnnouncementRoutes } from "../src/adminApi/routes/announcements.js";
import { RichMessageSender } from "../src/bot/richMessages.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { toPatch } from "../src/modules/announcements/announcePatch.js";
import {
  AnnouncementImageStore,
  parseStoredAnnouncements,
  ScheduledAnnouncementService,
  ScheduledAnnouncementStore,
} from "../src/modules/announcements/scheduledAnnouncements.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { FakeAnnouncementSender } from "./helpers/fakeAnnouncementSender.js";

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2);
const JPG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1);
const NINE = new Date(2026, 9, 3, 9, 0, 0);

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "announce-image-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function setup() {
  const sender = new FakeAnnouncementSender();
  const audit = new AuditLogStore();
  const service = new ScheduledAnnouncementService({
    store: new ScheduledAnnouncementStore(),
    sender,
    audit,
    images: new AnnouncementImageStore(dir),
    now: () => NINE,
  });
  const created = service.create({
    groupId: "g1",
    cron: "0 9 * * *",
    content: { text: "看海报" },
    actorId: "admin",
  });
  if (!created.ok) {
    throw new Error(created.error);
  }
  const { id } = created.announcement;
  service.setEnabled(id, true, "admin");
  return { sender, audit, service, id };
}

describe("定时发言带图片", () => {
  it("到点先发图再发正文；算一次触发，每次都重新上传原图", async () => {
    const { sender, service, id } = setup();
    expect((await service.setImage(id, PNG, "admin")).ok).toBe(true);

    const summary = await service.runOnce(NINE);

    expect(summary).toMatchObject({ fired: 1, sent: 1, failed: 0 });
    expect(sender.images).toHaveLength(1);
    expect([...sender.images[0]!.data]).toEqual([...PNG]);
    expect(sender.plainMessages.map((item) => item.content)).toEqual(["看海报"]);

    await service.sendNow(id, "admin");
    expect(sender.images).toHaveLength(2);
  });

  it("图片无法发送：正文照发，私信说明，不重试", async () => {
    const { sender, audit, service, id } = setup();
    await service.setImage(id, PNG, "admin");
    sender.failImage = true;

    expect((await service.runOnce(NINE)).sent).toBe(1);
    expect((await service.runOnce(NINE)).skippedDuplicate).toBe(1);

    expect(sender.plainMessages).toHaveLength(1);
    expect(sender.directMessages).toHaveLength(1);
    expect(sender.directMessages[0]?.message.markdown).toContain("图片发送失败");
    expect(sender.directMessages[0]?.message.markdown).toContain("fake image failure");
    expect(audit.all().at(-1)?.reason).toContain("图片发送失败");
  });

  it("图片文件丢了：正文照发，提示重新上传", async () => {
    const { sender, service, id } = setup();
    await service.setImage(id, PNG, "admin");
    await rm(dir, { recursive: true });

    expect((await service.runOnce(NINE)).sent).toBe(1);

    expect(sender.images).toHaveLength(0);
    expect(sender.directMessages[0]?.message.text).toContain("请重新上传");
  });

  it("按文件头认格式；换图、移除、删任务都会清除旧文件", async () => {
    const { service, id } = setup();
    expect(await service.setImage(id, Uint8Array.of(0x47, 0x49, 0x46), "admin")).toMatchObject({
      ok: false,
      error: "仅支持 png 和 jpg 图片",
    });
    expect(await service.setImage(id, new Uint8Array(5 * 1024 * 1024 + 1), "admin")).toMatchObject({
      ok: false,
      error: "图片不能超过 5 MB",
    });
    expect(await readdir(dir)).toEqual([]);

    await service.setImage(id, PNG, "admin");
    await service.setImage(id, JPG, "admin");
    await expect.poll(() => readdir(dir)).toHaveLength(1);
    expect((await readdir(dir))[0]).toMatch(/\.jpg$/u);

    // 改正文不影响图片
    service.update(id, { content: { text: "修改内容后重试" } }, "admin");
    expect((await service.readImage(id))?.file).toMatch(/\.jpg$/u);

    const task = service.find(id)!;
    const clear = toPatch("image", "clear", task);
    expect(clear.ok && service.update(id, clear.patch, "admin").ok).toBe(true);
    expect(service.find(id)?.content.image).toBeUndefined();
    await expect.poll(() => readdir(dir)).toEqual([]);

    await service.setImage(id, PNG, "admin");
    service.remove(id, "admin");
    await expect.poll(() => readdir(dir)).toEqual([]);
  });

  it("数据库中的文件名不合规就当没有图片，无法读取目录外的文件", () => {
    const stored = (file: string) =>
      parseStoredAnnouncements(
        "g1",
        JSON.stringify([
          { id: "a", cron: "0 9 * * *", content: { text: "x", image: { file, bytes: 1 } } },
        ]),
      )[0]?.content.image;

    expect(stored("../../.env")).toBeUndefined();
    const file = `${randomUUID()}.png`;
    expect(stored(file)).toEqual({ file, bytes: 1 });
  });
});

describe("群图片发送通道", () => {
  it("停机静默时不上传也不发；平时先上传再发", async () => {
    const api = new FakeQQOfficialAPI();
    let silenced = true;
    const sender = new RichMessageSender(api, { sendGuard: () => !silenced });

    expect((await sender.sendImageToGroup("g1", "a.png", PNG)).ok).toBe(true);
    expect(api.uploadedGroupImages).toHaveLength(0);

    silenced = false;
    expect(await sender.sendImageToGroup("g1", "a.png", PNG)).toEqual({ ok: true, detail: "" });
    expect(api.uploadedGroupImages).toHaveLength(1);
    expect(api.sentGroupImages).toHaveLength(1);

    api.failGroupImages = true;
    expect((await sender.sendImageToGroup("g1", "a.png", PNG)).ok).toBe(false);
  });
});

describe("图片接口", () => {
  it("5 MB 的图能传进来，预览原样取回", async () => {
    const saved: Uint8Array[] = [];
    const app = Fastify();
    registerAnnouncementRoutes(app, {
      actorOf: () => "admin",
      writers: () => ({
        setAnnouncementImage: async ({ data }: { data: Uint8Array }) => {
          saved.push(data);
          return { ok: true };
        },
        announcementImage: async () => ({ contentType: "image/png", data: PNG }),
      }),
    } as never);
    const big = Buffer.alloc(5 * 1024 * 1024, 1);
    const url = "/api/scheduled-announcements/a1/image";

    const upload = await app.inject({ method: "POST", url, payload: { data: big.toString("base64") } });
    expect(upload.statusCode).toBe(200);
    expect(saved[0]?.byteLength).toBe(big.byteLength);

    const preview = await app.inject({ method: "GET", url });
    expect(preview.headers["content-type"]).toBe("image/png");
    expect(preview.headers["x-content-type-options"]).toBe("nosniff");
    expect([...preview.rawPayload]).toEqual([...PNG]);
    await app.close();
  });
});
