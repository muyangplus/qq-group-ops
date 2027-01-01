import { describe, expect, it } from "vitest";

import { createPersistentRuntime } from "./helpers/persistenceRuntime.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

const actions = {
  recalled: true,
  muted: false,
  muteDurationSeconds: 0,
  kicked: false,
  blacklist: "" as const,
};

for (const driver of TEST_DATABASES) {
  describe(`匿名化之后继续用 [${driver.name}]`, () => {
    it("内存和数据库都无法识别该成员，再处理旧记录也不会把原文写回去", async () => {
      const database = await driver.create();
      try {
        const runtime = createPersistentRuntime(database.queryable);
        await runtime.load();
        runtime.joinAudit.submit("g1", "u1", "我是张三", "r1");
        const punishment = await runtime.punishments.create({
          groupId: "g1",
          userId: "u1",
          ruleReason: "广告",
          messageExcerpt: "原文",
          actions,
        });
        const { appeal } = await runtime.appeals.submit({
          punishment,
          userId: "u1",
          reason: "我是张三，误判",
        });

        // 不先等写库：排队中的写入也要被匿名化到
        await runtime.privacy.anonymize("u1");

        const code = punishment.recordId;
        expect(runtime.joinAudit.get("r1").userId).not.toBe("u1");
        expect(runtime.punishments.get(code)?.userId).not.toBe("u1");
        expect(runtime.appeals.get(appeal.appealId)).toMatchObject({ reason: "" });

        await runtime.punishments.kick({ code, actorId: "mod" });
        await runtime.flush();
        const { rows } = await database.queryable.query<{
          user_id: string;
          message_excerpt: string;
        }>("SELECT user_id, message_excerpt FROM punishment_records");
        expect(rows).toHaveLength(1);
        expect(rows[0]?.user_id).not.toBe("u1");
        expect(rows[0]?.message_excerpt).toBe("");
      } finally {
        await database.cleanup();
      }
    });
  });
}

describe("活动通知的写入", () => {
  it("和其他写入走同一个队列，写失败会被计数", async () => {
    const database = await TEST_DATABASES[0]!.create();
    try {
      const runtime = createPersistentRuntime(database.queryable);
      await runtime.load();
      await database.queryable.query("DROP TABLE activity_notifications");
      await runtime.activityNotifications.notifyParticipants({
        activityId: "a1",
        groupId: "g1",
        userIds: ["u1"],
        kind: "cancelled",
        text: "活动取消了",
      });
      await runtime.flush();
      expect(runtime.writeQueue.failures).toBe(1);
    } finally {
      await database.cleanup();
    }
  });
});
