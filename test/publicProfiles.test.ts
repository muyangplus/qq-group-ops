import { describe, expect, it } from "vitest";

import { createAdminApiEntities } from "../src/adminApi/entityRef.js";
import { createRepositories } from "../src/app/persistence.js";
import { createRuntime } from "../src/app/runtime.js";
import { migrate } from "../src/infra/db/migrate.js";
import { openSqliteDatabase } from "../src/infra/db/sqliteDatabase.js";
import { SqliteQueryable } from "../src/infra/db/sqliteQueryable.js";
import { QQOfficialEventMapper } from "../src/infra/qq/qqOfficialEventMapper.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";
import { PublicProfileService } from "../src/modules/identity/publicProfiles.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { JoinRequestSyncService } from "../src/modules/join/joinAuditSync.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";

const OPENID = "0123456789ABCDEF0123456789ABCDEF";
const DAY = 24 * 60 * 60 * 1_000;

async function openRepositories() {
  const db = new SqliteQueryable(await openSqliteDatabase(":memory:"));
  await migrate(db);
  return createRepositories(db);
}

describe("PublicProfileService", () => {
  it("头像：官方给的地址优先，否则按 AppID + openid 拼；内部操作者没有头像", () => {
    const service = new PublicProfileService({ appId: "102" });
    expect(service.avatarUrlOf(OPENID)).toBe(
      `https://q.qlogo.cn/qqapp/102/${OPENID}/100`,
    );
    expect(service.avatarUrlOf("bot:auto")).toBeUndefined();
    service.observe(OPENID, { avatarUrl: "https://example.com/a.png" });
    expect(service.avatarUrlOf(OPENID)).toBe("https://example.com/a.png");
    expect(new PublicProfileService().avatarUrlOf(OPENID)).toBeUndefined();
  });

  it("不接受非 https 的头像地址，昵称去掉控制字符", () => {
    const service = new PublicProfileService();
    service.observe(OPENID, {
      nickname: " 小\u202E明\n",
      avatarUrl: "javascript:alert(1)",
    });
    expect(service.nicknameOf(OPENID)).toBe("小明");
    expect(service.avatarUrlOf(OPENID)).toBeUndefined();
  });

  it("没变化时一天最多写一次库；改名立即写；重启后还在；过期清掉", async () => {
    const repositories = await openRepositories();
    let writes = 0;
    let now = Date.parse("2026-12-01T00:00:00Z");
    const repository = {
      findAll: () => repositories.publicProfiles.findAll(),
      removeSeenBefore: (cutoff: Date) =>
        repositories.publicProfiles.removeSeenBefore(cutoff),
      save: async (profile: Parameters<typeof repositories.publicProfiles.save>[0]) => {
        writes += 1;
        await repositories.publicProfiles.save(profile);
      },
    };
    const service = new PublicProfileService({ repository, clock: () => now });
    service.observe(OPENID, { nickname: "小明" });
    service.observe(OPENID, { nickname: "小明" });
    service.observe(OPENID, {});
    service.observe(OPENID, { nickname: "大明" });
    now += DAY;
    service.observe(OPENID, { nickname: "大明" });
    expect(await service.pruneOlderThan(new Date(now - DAY))).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writes).toBe(3);

    const restarted = new PublicProfileService({ repository });
    await restarted.load();
    expect(restarted.nicknameOf(OPENID)).toBe("大明");
    expect(await restarted.pruneOlderThan(new Date(now + 1))).toBe(1);
    expect(await repositories.publicProfiles.findAll()).toEqual([]);
  });
});

describe("昵称的来源", () => {
  it("群消息带昵称和头像；没有昵称时用群名片", () => {
    const mapper = new QQOfficialEventMapper();
    const map = (author: Record<string, unknown>) =>
      mapper.map("GROUP_MESSAGE_CREATE", {
        id: "m1",
        group_openid: "g1",
        content: "你好",
        author: { member_openid: OPENID, ...author },
      });
    expect(map({ username: "小明", avatar: "https://example.com/a.png" })).toMatchObject({
      nickname: "小明",
      avatarUrl: "https://example.com/a.png",
    });
    expect(map({ member_nickname: "计科 小明" })).toMatchObject({ nickname: "计科 小明" });
    expect(map({})).not.toHaveProperty("nickname");
  });

  it("运行时接线：发言与入群申请都会记下并落库", async () => {
    const repositories = await openRepositories();
    const runtime = createRuntime(loadSettings({ DATABASE_URL: "memory" }), {
      repositories,
    });
    await runtime.load();
    await runtime.router.handle({
      type: "group_message",
      groupId: "g1",
      userId: "u1",
      messageId: "m1",
      content: "你好",
      nickname: "小明",
    });
    await runtime.router.handle({
      type: "join_request",
      groupId: "g1",
      userId: "u2",
      requestId: "r1",
      applicantName: "小红",
    });
    await runtime.flush();
    const rows = await repositories.publicProfiles.findAll();
    expect(rows.map((row) => row.nickname)).toEqual(["小明", "小红"]);
  });

  it("同步官方列表时，已在队列里的申请也能补上昵称", async () => {
    const api = new FakeQQOfficialAPI();
    api.getJoinRequests = async () => [
      { join_request_id: "r1", member_openid: "u1", username: "小明" },
    ];
    const joinAudit = new JoinAuditService(new AuditLogStore());
    joinAudit.submit("g1", "u1", "", "r1");
    const seen: Array<[string, string | undefined]> = [];
    await new JoinRequestSyncService(api, joinAudit, {
      onApplicantSeen: (userId, nickname) => seen.push([userId, nickname]),
    }).syncGroup("g1");
    expect(seen).toEqual([["u1", "小明"]]);
  });
});

it("管理接口：人带昵称和头像，展示文本仍是绑定号；群不带", () => {
  const entities = createAdminApiEntities({
    qqOf: () => "10002",
    nicknameOf: () => "小明",
    avatarUrlOf: () => "https://example.com/a.png",
  });
  expect(entities.user("u1")).toMatchObject({
    label: "10002",
    nickname: "小明",
    avatarUrl: "https://example.com/a.png",
  });
  expect(entities.group("g1")).not.toHaveProperty("nickname");
});
