import { describe, expect, it } from "vitest";

import { AuditStatus } from "../src/kernel/enums.js";
import { utcNow } from "../src/kernel/models.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";

describe("AuditLogStore", () => {
  it("appends and finds records by group", () => {
    const log = new AuditLogStore();
    const record = {
      recordId: "1",
      groupId: "g1",
      actorId: "admin",
      action: "approve_join_request",
      status: AuditStatus.Approved,
      reason: "",
      createdAt: utcNow(),
    };

    log.append(record);

    expect(log.findByGroup("g1")).toEqual([record]);
    expect(log.findByGroup("g2")).toEqual([]);
    expect(log.all()).toEqual([record]);
  });

  it("loads and prunes far more records than fit in one function call", async () => {
    const records = Array.from({ length: 200_000 }, (_, i) => ({
      recordId: String(i),
      groupId: "g1",
      actorId: "admin",
      action: "test",
      status: AuditStatus.Approved,
      reason: "",
      createdAt: new Date(i),
    }));
    const log = new AuditLogStore({
      append: async () => undefined,
      findByGroup: async () => [],
      findAll: async () => records,
      deleteOlderThan: async () => undefined,
    });

    await log.load();
    expect(log.all()).toHaveLength(200_000);
    expect(await log.pruneOlderThan(new Date(10))).toBe(10);
    expect(log.all()).toHaveLength(199_990);
  });
});
