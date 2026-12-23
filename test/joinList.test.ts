import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createRuntime } from "../src/app/runtime.js";
import type { Runtime } from "../src/app/runtimeTypes.js";
import { WriteQueue } from "../src/infra/db/writeQueue.js";
import { FakeQQOfficialAPI } from "../src/infra/qq/fakeQqOfficial.js";
import { loadSettings } from "../src/kernel/config.js";
import { JoinDecisionMode, JoinRequestStatus } from "../src/kernel/enums.js";
import { AuditLogStore } from "../src/modules/audit/audit.js";
import { JoinApprovalService } from "../src/modules/join/joinApproval.js";
import { JoinAuditService } from "../src/modules/join/joinAudit.js";
import { JoinListService } from "../src/modules/join/joinList.js";
import { describeJoinListCheck } from "../src/modules/join/joinListMatch.js";
import { SqlJoinListRepository } from "../src/modules/join/joinListRepository.js";
import { JoinRuleEvaluator } from "../src/modules/join/joinRules.js";
import { MemberRoster } from "../src/modules/profile/memberRoster.js";
import {
  GroupConfigStore,
  type GroupConfigOverride,
} from "../src/modules/rules/groupConfig.js";
import { TEST_DATABASES } from "./helpers/testDatabases.js";

const T0 = new Date("2026-12-23T04:00:00.000Z");
const DAY = 24 * 60 * 60 * 1_000;

const ROSTER = MemberRoster.fromIndex({
  classes: ["材化2211", "材化2212", "环工2414"],
  majors: ["材料化学", "环境工程"],
  classInfo: {
    材化2211: { major: "材料化学", college: "化学学院", year: "2022" },
    材化2212: { major: "材料化学", college: "化学学院", year: "2022" },
    环工2414: { major: "环境工程", college: "环境学院", year: "2024" },
  },
});

/** 都是编的名字。 */
const PEOPLE = [
  { name: "张三", className: "材化2211" },
  { name: "李四", className: "材料化学2212" },
  { name: "王五", className: "" },
  { name: "赵六", className: "材化2211" },
  { name: "赵六", className: "环工2414" },
  { name: "阿依古丽·买买提", className: "环工2414" },
];

function listHarness() {
  const clock = { now: T0 };
  const lists = new JoinListService({ now: () => clock.now });
  const rules = new JoinRuleEvaluator(ROSTER);
  rules.setLists(lists);
  return { clock, lists, rules };
}

describe("名单核对", () => {
  const { lists, rules } = listHarness();
  lists.replace("g1", PEOPLE, 30, "admin");
  const outcome = (answer: string) => rules.checkList("g1", answer)?.outcome;

  it.each([
    ["材化2211 张三", "matched"],
    ["姓名：张三，22级材料化学11班", "matched"],
    // 名单里写的是专业全称，也归到同一个班
    ["材化2212李四", "matched"],
    // 名单没写班级时只看姓名
    ["环工2414 王五", "matched"],
    ["材化2212 张三", "class_mismatch"],
    ["我叫张三", "class_unknown"],
    // 写了两个班，不替申请人挑
    ["材化2211 材化2212 张三", "class_unknown"],
    ["材化2211 钱七", "not_found"],
    ["材化2211 张三丰", "not_found"],
    ["材化2211", "unreadable"],
    ["", "unreadable"],
  ])("%s → %s", (answer, expected) => {
    expect(outcome(answer)).toBe(expected);
  });

  it("同名的人写对其中一个班就算，并提示审核员有重名", () => {
    const check = rules.checkList("g1", "环工2414 赵六")!;
    expect(check).toEqual({ outcome: "matched", sameName: true });
    expect(describeJoinListCheck(check)).toContain("不止一个人叫这个名字");
  });

  it("别的群没有名单：不核对", () => {
    expect(rules.checkList("g2", "材化2211 张三")).toBeUndefined();
  });

  it("没有班级库时按字面核对，不会把长名字、多位班号认成短的", () => {
    const bare = new JoinRuleEvaluator();
    bare.setLists(lists);
    const check = (answer: string) => bare.checkList("g1", answer)?.outcome;
    expect(check("材化2211 张三")).toBe("matched");
    expect(check("环工-2414，阿依古丽·买买提")).toBe("matched");
    expect(check("材化22110 张三")).toBe("class_unknown");
    expect(check("材化2211 张三丰")).toBe("unreadable");
  });

  it("说明里不写名单上的班级，也不说已验证身份", () => {
    for (const answer of ["材化2212 张三", "材化2211 张三"]) {
      const text = describeJoinListCheck(rules.checkList("g1", answer)!);
      expect(text).not.toMatch(/22\d\d|已验证/u);
    }
  });
});

describe("JoinListService", () => {
  it("概况只有数量；重复行合并；整份替换", () => {
    const { lists } = listHarness();
    const summary = lists.replace(
      "g1",
      [...PEOPLE, { name: " 张三 ", className: "材化2211" }],
      30,
      "admin",
    );
    expect(summary.total).toBe(PEOPLE.length);
    expect(summary.classes[0]).toEqual({ className: "材化2211", count: 2 });
    expect(JSON.stringify(summary)).not.toContain("张三");

    lists.replace("g1", [{ name: "钱七", className: "" }], 7, "admin");
    expect(lists.summary("g1")?.total).toBe(1);
  });

  it("到期立刻不再使用，清理任务再把它删掉；可以延长", () => {
    const { clock, lists } = listHarness();
    lists.replace("g1", PEOPLE, 1, "admin");
    lists.replace("g2", PEOPLE, 1, "admin");
    lists.keepFor("g2", 10);

    clock.now = new Date(T0.getTime() + DAY);
    expect(lists.has("g1")).toBe(false);
    expect(lists.has("g2")).toBe(true);
    expect(lists.keepFor("g1", 10)).toBeUndefined();
    expect(lists.removeExpired()).toEqual([{ groupId: "g1", total: 6 }]);
    expect(lists.removeExpired()).toEqual([]);
  });

  it("内容或天数不合格时说明原因，原名单不变", () => {
    const { lists } = listHarness();
    lists.replace("g1", PEOPLE, 30, "admin");
    const replace = (entries: typeof PEOPLE, days = 30) => () =>
      lists.replace("g1", entries, days, "admin");
    expect(replace([])).toThrow("名单是空的");
    expect(replace([{ name: " ", className: "材化2211" }])).toThrow("第 1 行没有姓名");
    expect(replace([{ name: "长".repeat(41), className: "" }])).toThrow("太长");
    expect(replace(PEOPLE, 0)).toThrow("保留天数");
    expect(replace(PEOPLE, 181)).toThrow("保留天数");
    expect(replace(PEOPLE, Number.NaN)).toThrow("保留天数");
    expect(lists.summary("g1")?.total).toBe(6);
  });
});

describe("要求在名单里", () => {
  let api: FakeQQOfficialAPI;
  let joinAudit: JoinAuditService;
  let approval: JoinApprovalService;
  let lists: JoinListService;
  let configStore: GroupConfigStore;

  beforeEach(() => {
    const harness = listHarness();
    lists = harness.lists;
    api = new FakeQQOfficialAPI();
    joinAudit = new JoinAuditService(new AuditLogStore());
    configStore = new GroupConfigStore({ groupId: "__default__" });
    approval = new JoinApprovalService(api, joinAudit, configStore, harness.rules);
  });

  const apply = async (
    answer: string,
    config: Omit<GroupConfigOverride, "groupId">,
  ) => {
    configStore.setOverride({ groupId: "g1", ...config });
    joinAudit.submit("g1", "u1", answer, "r1");
    return approval.applyJoinRules("g1", "r1");
  };

  it("对得上就按规则自动通过", async () => {
    lists.replace("g1", PEOPLE, 30, "admin");
    const { action } = await apply("材化2211 张三", {
      joinDecision: JoinDecisionMode.ApproveOnMatch,
      joinRequireListed: true,
    });
    expect(action).toBe("approve");
    expect(joinAudit.get("r1").status).toBe(JoinRequestStatus.Approved);
  });

  it.each([
    JoinDecisionMode.ApproveOnMatch,
    JoinDecisionMode.RejectOnMismatch,
    JoinDecisionMode.AutoApprove,
  ])("只是名单对不上：%s 也转人工", async (joinDecision) => {
    lists.replace("g1", PEOPLE, 30, "admin");
    const { action, opinion } = await apply("材化2212 张三", {
      joinDecision,
      joinRequireListed: true,
    });
    expect(action).toBe("manual");
    expect(opinion).toContain("填写的班级对不上");
    expect(api.joinRequestReviews).toEqual([]);
  });

  it("别的要求也没满足时照旧自动拒绝，理由不提名单", async () => {
    lists.replace("g1", PEOPLE, 30, "admin");
    const { action } = await apply("想加入", {
      joinDecision: JoinDecisionMode.RejectOnMismatch,
      joinRequireClass: true,
      joinRequireListed: true,
    });
    expect(action).toBe("reject");
    expect(joinAudit.get("r1").reviewerId).toBe("bot:auto");
    expect(JSON.stringify(api.joinRequestReviews)).not.toContain("名单");
  });

  it("没有名单时全部转人工，并写明原因", async () => {
    const { action, opinion } = await apply("材化2211 张三", {
      joinDecision: JoinDecisionMode.AutoApprove,
      joinRequireListed: true,
    });
    expect(action).toBe("manual");
    expect(opinion).toContain("没有入群名单");
  });

  it("没开这一项时名单只作提示，不影响结果", async () => {
    lists.replace("g1", PEOPLE, 30, "admin");
    const { action, opinion } = await apply("材化2211 钱七", {
      joinDecision: JoinDecisionMode.ApproveOnMatch,
      joinRequireClass: true,
    });
    expect(action).toBe("approve");
    expect(opinion).toContain("本群名单里没有这个姓名");
  });

  it("审核员没写理由时，给申请人的理由不透露名单内容", async () => {
    lists.replace("g1", PEOPLE, 30, "admin");
    await apply("材化2212 张三", { joinRequireListed: true });
    expect(approval.suggestRejectReason("r1")).toBe(
      "填写的信息和本群名单对不上，请核对姓名和班级后重新申请。",
    );
  });
});

describe.each(TEST_DATABASES)("名单落库（$name）", ({ create }) => {
  let database: Awaited<ReturnType<typeof create>>;
  beforeEach(async () => {
    database = await create();
  });
  afterEach(() => database.cleanup());

  it("重启后还能核对；到期后从库里删掉", async () => {
    const queue = new WriteQueue();
    const clock = { now: T0 };
    const open = () =>
      new JoinListService({
        repository: new SqlJoinListRepository(database.queryable),
        queue,
        now: () => clock.now,
      });
    const first = open();
    first.replace("g1", PEOPLE, 30, "admin");
    first.replace("g1", PEOPLE.slice(0, 2), 1, "admin");
    await queue.flush();

    const second = open();
    await second.load();
    expect(second.summary("g1")).toEqual(first.summary("g1"));

    clock.now = new Date(T0.getTime() + 2 * DAY);
    second.removeExpired();
    await queue.flush();
    const { rows } = await database.queryable.query("SELECT * FROM join_lists");
    expect(rows).toEqual([]);
  });
});

describe("真实装配", () => {
  let runtime: Runtime;
  beforeEach(async () => {
    runtime = createRuntime(
      loadSettings({ DATABASE_URL: "memory", ADMIN_USER_IDS: "root" }),
    );
    await runtime.load();
  });

  it("/pending 带上核对结果", async () => {
    await runtime.commandService.handle("g1", "root", "/bind qq 10001");
    await runtime.commandService.handle("g1", "root", "/bind group 654321");
    runtime.joinLists.replace("g1", PEOPLE, 30, "root");
    runtime.joinAudit.submit("g1", "u9", "材化2211 张三", "r9");
    const { text } = await runtime.commandService.handle("g1", "root", "/pending");
    expect(text).toContain("名单：和本群名单对得上");
  });
});
