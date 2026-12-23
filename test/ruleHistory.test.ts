import { describe, expect, it } from "vitest";

import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { DEFAULT_GROUP_ID, GroupConfigStore } from "../src/modules/rules/groupConfig.js";
import { SqlRuleChangeRepository } from "../src/modules/rules/ruleChangeRepository.js";
import { RULE_HISTORY_MAX, RuleHistoryService } from "../src/modules/rules/ruleHistory.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

const editor = { actorId: "admin" };

function harness() {
  const store = new GroupConfigStore();
  const history = new RuleHistoryService(store);
  const latest = () => history.list("g1")[0]!;
  return { store, history, latest };
}

describe("规则改动记录", () => {
  it("记下谁改的、改动前后的值，没有实际变化不记", () => {
    const { store, history, latest } = harness();
    store.setOverride({ groupId: "g1", muteDurationSeconds: 60 }, editor);
    store.setOverride({ groupId: "g1", muteDurationSeconds: 60 }, editor);
    expect(history.list("g1")).toHaveLength(1);
    expect(latest()).toMatchObject({
      actorId: "admin",
      revertOf: "",
      fields: [
        {
          field: "muteDurationSeconds",
          before: { own: false, value: 600 },
          after: { own: true, value: 60 },
        },
      ],
    });
  });

  it("改回时恢复成继承，而不是写死当时的全局值", () => {
    const { store, history, latest } = harness();
    store.setOverride({ groupId: "g1", muteDurationSeconds: 60 }, editor);
    history.revert(latest(), "boss");
    store.setOverride({ groupId: DEFAULT_GROUP_ID, muteDurationSeconds: 120 }, editor);
    expect(store.get("g1").muteDurationSeconds).toBe(120);
    expect(store.overriddenFields("g1").size).toBe(0);
  });

  it("改回也是一次改动，可以再改回来", () => {
    const { store, history, latest } = harness();
    store.setOverride({ groupId: "g1", muteDurationSeconds: 60 }, editor);
    const first = latest();
    history.revert(first, "boss");
    expect(latest()).toMatchObject({ actorId: "boss", revertOf: first.changeId });
    history.revert(latest(), "boss");
    expect(store.get("g1").muteDurationSeconds).toBe(60);
  });

  it("整群恢复默认能一次改回来，只记一条", () => {
    const { store, history, latest } = harness();
    store.setOverride(
      { groupId: "g1", muteDurationSeconds: 60, keywords: ["甲"], blockLinks: true },
      editor,
    );
    store.removeOverride("g1", editor);
    history.revert(latest(), "boss");
    expect(store.get("g1")).toMatchObject({
      muteDurationSeconds: 60,
      keywords: ["甲"],
      blockLinks: true,
    });
    expect(history.list("g1")).toHaveLength(3);
  });

  it("后来又改过的项不动，其余照常改回", () => {
    const { store, history, latest } = harness();
    store.setOverride({ groupId: "g1", muteDurationSeconds: 60, blockLinks: true }, editor);
    const first = latest();
    store.setOverride({ groupId: "g1", muteDurationSeconds: 90 }, editor);
    const plan = history.revert(first, "boss");
    expect(plan.conflicts).toEqual(["muteDurationSeconds"]);
    expect(store.get("g1")).toMatchObject({ muteDurationSeconds: 90, blockLinks: false });
  });

  it("关键词：只撤这一次加的和删的，后来加的留着", () => {
    const { store, history, latest } = harness();
    store.setOverride({ groupId: "g1", keywords: ["甲", "乙"] }, editor);
    store.setOverride({ groupId: "g1", keywords: ["乙", "丙"] }, editor);
    const middle = latest();
    store.setOverride({ groupId: "g1", keywords: ["乙", "丙", "丁"] }, editor);
    history.revert(middle, "boss");
    expect([...store.get("g1").keywords].sort()).toEqual(["丁", "乙", "甲"].sort());
  });

  it("已经和改动前一样时什么都不做", () => {
    const { store, history, latest } = harness();
    store.setOverride({ groupId: "g1", blockLinks: true }, editor);
    const first = latest();
    store.clearFields("g1", ["blockLinks"], editor);
    expect(history.revert(first, "boss")).toEqual({ targets: new Map(), conflicts: [] });
    expect(history.list("g1")).toHaveLength(2);
  });

  it.each(TEST_DATABASES)("落库（$name）：重启后还能改回；超过条数和保留期的删掉", async ({ create }) => {
    const db = await create();
    const repository = new SqlRuleChangeRepository(db.queryable);
    const queue = new WriteQueue();
    const store = new GroupConfigStore();
    let now = 0;
    const history = new RuleHistoryService(
      store,
      repository,
      queue,
      () => new Date((now += 1000)),
    );
    for (let index = 0; index < RULE_HISTORY_MAX + 2; index += 1) {
      store.setOverride({ groupId: "g1", muteDurationSeconds: 1000 + index }, editor);
    }
    await queue.flush();
    expect(queue.failures).toBe(0);
    expect(await repository.findAll()).toHaveLength(RULE_HISTORY_MAX);

    const restarted = new RuleHistoryService(store, repository, queue);
    await restarted.load();
    expect(restarted.list("g1")).toEqual(history.list("g1"));
    restarted.revert(restarted.list("g1")[0]!, "boss");
    expect(store.get("g1").muteDurationSeconds).toBe(1000 + RULE_HISTORY_MAX);

    await queue.flush();
    expect(await restarted.pruneOlderThan(new Date(60_000))).toBeGreaterThan(0);
    const kept = await repository.findAll();
    expect(kept.every((change) => change.at.getTime() >= 60_000)).toBe(true);
    expect(kept).toHaveLength(restarted.list("g1").length);
    await db.cleanup();
  });
});
