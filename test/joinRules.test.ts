import { describe, expect, it } from "vitest";

import { ClassAliasService } from "../src/modules/profile/classAliases.js";
import { JoinDecisionMode, JoinRuleEvaluator } from "../src/modules/join/joinRules.js";
import { MemberRoster } from "../src/modules/profile/memberRoster.js";

const roster = MemberRoster.fromIndex({
  classes: ["材化2211", "计科2201"],
  majors: ["材料化学", "计算机科学与技术"],
  classInfo: {
    材化2211: {
      major: "材料化学",
      college: "化学与生命科学学院",
      year: "2022",
    },
  },
});

const evaluator = new JoinRuleEvaluator(roster);
const classAndName = {
  requireClass: true,
  requireName: true,
  opinionEnabled: true,
} as const;

describe("JoinRuleEvaluator", () => {
  it("matches 班级+姓名 and explains the hit", () => {
    const result = evaluator.evaluate("材化2211 张三", {
      ...classAndName,
      mode: "manual",
    });

    expect(result.matched).toBe(true);
    expect(result.className).toBe("材化2211");
    expect(result.major).toBe("材料化学");
    expect(result.name).toBe("张三");
    expect(result.action).toBe("manual");
    expect(result.opinion).toContain("审核意见");
    expect(result.opinion).toContain("班级 材化2211（材料化学 / 化学与生命科学学院 / 2022 级）");
    expect(result.opinion).toContain("姓名 张三");
    expect(result.opinion).toContain("建议：人工核实");
  });

  it("lists what is missing", () => {
    const result = evaluator.evaluate("我想加入", {
      ...classAndName,
      mode: "manual",
    });

    expect(result.matched).toBe(false);
    expect(result.missing).toEqual(["班级", "姓名"]);
    expect(result.opinion).toContain("缺少：班级、姓名");
  });

  it("supports every decision mode", () => {
    const modes = [
      ["auto_approve", "材化2211 张三", "approve"],
      ["auto_approve", "随便", "approve"],
      ["approve_on_match", "材化2211 张三", "approve"],
      ["approve_on_match", "随便", "manual"],
      ["reject_on_match", "材化2211 张三", "reject"],
      ["reject_on_match", "随便", "manual"],
      ["reject_on_mismatch", "材化2211 张三", "manual"],
      ["reject_on_mismatch", "随便", "reject"],
      ["manual", "材化2211 张三", "manual"],
    ] as const;

    for (const [mode, answer, expected] of modes) {
      const result = evaluator.evaluate(answer, { ...classAndName, mode });
      expect(result.action, `${mode} / ${answer}`).toBe(expected);
    }
  });

  it("requires the class roster for class rules", () => {
    const withoutRoster = new JoinRuleEvaluator(undefined);
    const result = withoutRoster.evaluate("材化2211 张三", {
      ...classAndName,
      mode: "approve_on_match",
    });

    expect(result.matched).toBe(false);
    expect(result.configIssue).toContain("班级库未加载");
    expect(result.action).toBe("manual");
    expect(withoutRoster.rosterAvailable).toBe(false);
  });

  it("falls back to manual review when no requirement is configured", () => {
    const result = evaluator.evaluate("随便", {
      mode: "approve_on_match",
      requireClass: false,
      requireName: false,
      opinionEnabled: true,
    });

    expect(result.matched).toBe(false);
    expect(result.configIssue).toContain("未配置入群审核规则");
    expect(result.action).toBe("manual");
    expect(result.opinion).toContain("建议：人工核实");
  });

  it("supports a custom answer pattern", () => {
    const ok = evaluator.evaluate("材化2211 张三", {
      mode: "approve_on_match",
      requireClass: true,
      requireName: true,
      answerPattern: "^材化\\d{4}\\s+\\S{2,4}$",
      opinionEnabled: true,
    });
    expect(ok.matched).toBe(true);
    expect(ok.action).toBe("approve");

    const bad = evaluator.evaluate("材化2211 张三 谢谢", {
      mode: "approve_on_match",
      requireClass: true,
      requireName: true,
      answerPattern: "^材化\\d{4}\\s+\\S{2,4}$",
      opinionEnabled: true,
    });
    expect(bad.matched).toBe(false);
    expect(bad.missing.join()).toContain("自定义规则");
    expect(bad.action).toBe("manual");
  });

  it("reports an invalid pattern and never auto decides", () => {
    const result = evaluator.evaluate("材化2211 张三", {
      mode: "reject_on_match",
      requireClass: true,
      requireName: true,
      answerPattern: "([unclosed",
      opinionEnabled: true,
    });

    expect(result.configIssue).toContain("不是合法正则");
    expect(result.action).toBe("manual");
  });

  it("omits the opinion when disabled", () => {
    const result = evaluator.evaluate("材化2211 张三", {
      ...classAndName,
      mode: "manual",
      opinionEnabled: false,
    });
    expect(result.opinion).toBe("");
  });

  it("accepts a class alias for the class match", () => {
    const aliases = new ClassAliasService();
    aliases.setRoster(roster);
    aliases.set("材化1班", "材化2211");
    const withAliases = new JoinRuleEvaluator(roster);
    withAliases.setAliases(aliases);

    const hit = withAliases.evaluate("材化1班 张三", {
      mode: "approve_on_match",
      requireClass: true,
      requireName: true,
      opinionEnabled: true,
    });
    expect(hit.matched).toBe(true);
    expect(hit.className).toBe("材化2211");
    expect(hit.name).toBe("张三");
    expect(hit.action).toBe("approve");

    // 不含别名的回答行为不变
    const miss = withAliases.evaluate("材化1班", {
      mode: "approve_on_match",
      requireClass: true,
      requireName: true,
      opinionEnabled: true,
    });
    expect(miss.name).toBeUndefined();
    expect(miss.action).toBe("manual");
  });

  it("enforces college / year allow and deny lists", () => {
    const base = {
      mode: "approve_on_match",
      requireClass: false,
      requireName: false,
      opinionEnabled: true,
    } as const;

    // 学院白名单：命中通过、不含则人工
    const allowHit = evaluator.evaluate("材化2211 张三", {
      ...base,
      allowColleges: ["化学与生命科学学院"],
    });
    expect(allowHit.matched).toBe(true);
    expect(allowHit.action).toBe("approve");

    const allowMiss = evaluator.evaluate("材化2211 张三", {
      ...base,
      allowColleges: ["计算机学院"],
    });
    expect(allowMiss.matched).toBe(false);
    expect(allowMiss.missing.join()).toContain("学院白名单");
    // 名单是硬约束：白名单外直接拒绝（不是转人工）
    expect(allowMiss.action).toBe("reject");

    // 学院黑名单：命中拒绝、其他学院不受影响
    const denyHit = evaluator.evaluate("材化2211 张三", {
      ...base,
      denyColleges: ["化学与生命科学学院"],
    });
    expect(denyHit.matched).toBe(false);
    expect(denyHit.missing.join()).toContain("学院黑名单");
    expect(denyHit.action).toBe("reject");

    const denyOther = evaluator.evaluate("材化2211 张三", {
      ...base,
      denyColleges: ["计算机学院"],
    });
    expect(denyOther.matched).toBe(true);
    expect(denyOther.action).toBe("approve");

    // 硬约束不能被 auto_approve 绕过
    const autoApproveBlocked = evaluator.evaluate("材化2211 张三", {
      ...base,
      mode: "auto_approve",
      denyColleges: ["化学与生命科学学院"],
    });
    expect(autoApproveBlocked.action).toBe("reject");

    // manual 模式仍交人工，只在意见里标明原因
    const manualBlocked = evaluator.evaluate("材化2211 张三", {
      ...base,
      mode: "manual",
      denyColleges: ["化学与生命科学学院"],
    });
    expect(manualBlocked.matched).toBe(false);
    expect(manualBlocked.action).toBe("manual");
    expect(manualBlocked.opinion).toContain("学院黑名单");
  });

  it("treats 班级库四位年份与面板两位写法为同一年级", () => {
    const base = {
      mode: "approve_on_match",
      requireClass: false,
      requireName: false,
      opinionEnabled: true,
    } as const;

    // 班级库存的是 2022，规则面板存的是 22
    const hit = evaluator.evaluate("材化2211 张三", { ...base, allowYears: ["22"] });
    expect(hit.matched).toBe(true);
    expect(hit.action).toBe("approve");

    // 四位写法同样能匹配
    const hitFour = evaluator.evaluate("材化2211 张三", { ...base, allowYears: ["2022"] });
    expect(hitFour.matched).toBe(true);

    const miss = evaluator.evaluate("材化2211 张三", { ...base, allowYears: ["24"] });
    expect(miss.matched).toBe(false);
    expect(miss.missing.join()).toContain("年级白名单");
    expect(miss.action).toBe("reject");

    const denyHit = evaluator.evaluate("材化2211 张三", {
      ...base,
      denyYears: ["22"],
    });
    expect(denyHit.matched).toBe(false);
    expect(denyHit.action).toBe("reject");
  });

  it("fails the allow list when the roster cannot identify college / year", () => {
    const base = {
      mode: "approve_on_match",
      requireClass: false,
      requireName: false,
      opinionEnabled: true,
    } as const;

    // 计科2201 在班级库里没有 classInfo → 拿不到学院 / 年级
    const allow = evaluator.evaluate("计科2201 李四", {
      ...base,
      allowColleges: ["化学与生命科学学院"],
    });
    expect(allow.matched).toBe(false);
    expect(allow.missing.join()).toContain("未识别到学院");

    // 只配黑名单时，识别不到就不拦
    const denyOnly = evaluator.evaluate("计科2201 李四", {
      ...base,
      denyColleges: ["化学与生命科学学院"],
    });
    expect(denyOnly.matched).toBe(true);
    expect(denyOnly.action).toBe("approve");
  });

  it("treats roster lists as configured rules and needs the roster", () => {
    // 只配名单也算「已配置规则」，不再报「未配置入群审核规则」
    const configured = evaluator.evaluate("材化2211 张三", {
      mode: "approve_on_match",
      requireClass: false,
      requireName: false,
      denyColleges: ["计算机学院"],
      opinionEnabled: true,
    });
    expect(configured.configIssue).toBeUndefined();

    // 没有班级库时：名单筛选无法判定 → 配置问题 + 人工
    const withoutRoster = new JoinRuleEvaluator(undefined);
    const result = withoutRoster.evaluate("材化2211 张三", {
      mode: "approve_on_match",
      requireClass: false,
      requireName: false,
      allowYears: ["22"],
      opinionEnabled: true,
    });
    expect(result.matched).toBe(false);
    expect(result.configIssue).toContain("班级库未加载");
    expect(result.missing.join()).toContain("学院 / 年级");
    expect(result.action).toBe("manual");
  });

  it("给申请人的拒绝理由只说缺什么，不带正则和审核意见", () => {
    const evaluator = new JoinRuleEvaluator(
      MemberRoster.fromIndex({ classes: ["材化2211"] }),
    );
    const settings = {
      mode: JoinDecisionMode.RejectOnMismatch,
      requireClass: true,
      requireName: false,
      answerPattern: "暗号\\d+",
      opinionEnabled: false,
    };

    // 关掉审核意见也有理由
    expect(evaluator.evaluate("你好", settings).rejectReason).toBe(
      "未填写班级。请补充班级后重新申请。",
    );
    const wrongPattern = evaluator.evaluate("材化2211", settings);
    expect(wrongPattern.action).toBe("reject");
    expect(wrongPattern.rejectReason).toBe("回答不符合入群问题的要求，请确认问题后重新申请。");
    // 不拒绝就没有理由
    expect(evaluator.evaluate("材化2211 暗号1", settings).rejectReason).toBe("");
  });

  describe("灵活识别与拒绝理由", () => {
    const flexible = new JoinRuleEvaluator(
      MemberRoster.fromIndex({
        classes: ["软件工程2301", "材化2211"],
        majors: ["软件工程", "材料化学"],
        classInfo: {
          软件工程2301: { major: "软件工程", college: "计算机学院", year: "2023" },
          材化2211: { major: "材料化学", college: "化学学院", year: "2022" },
        },
      }),
    );
    const strict = {
      ...classAndName,
      mode: JoinDecisionMode.RejectOnMismatch,
    };

    it("简称唯一对得上时算满足要求，意见里写明是推断的", () => {
      const result = flexible.evaluate("软工2301 张三", {
        ...classAndName,
        mode: JoinDecisionMode.ApproveOnMatch,
      });
      expect(result.action).toBe("approve");
      expect(result.opinion).toContain("按「软工2301」推断");
    });

    it("无法确定的班级不自动拒绝，也不自动通过", () => {
      for (const mode of [
        JoinDecisionMode.RejectOnMismatch,
        JoinDecisionMode.ApproveOnMatch,
      ]) {
        const result = flexible.evaluate("材花2211 张三", {
          ...classAndName,
          mode,
        });
        expect(result.action, mode).toBe("manual");
        expect(result.opinion).toContain("填写为「材花2211」");
      }
    });

    it("不凭推断出来的班级去拒绝", () => {
      const lists = {
        ...classAndName,
        mode: JoinDecisionMode.ApproveOnMatch,
        denyColleges: ["计算机学院"],
      };
      expect(flexible.evaluate("软工2301 张三", lists).action).toBe("manual");
      const certain = flexible.evaluate("软件工程2301 张三", lists);
      expect(certain.action).toBe("reject");
      expect(certain.rejectReason).toBe(
        "按你填写的班级，学院不在本群允许范围内。",
      );
      expect(
        flexible.evaluate("软工2301 张三", {
          ...classAndName,
          mode: JoinDecisionMode.RejectOnMatch,
        }).action,
      ).toBe("manual");
    });

    it.each([
      ["", "未填写回答，请写明班级和姓名后重新申请。"],
      ["让我进去", "未填写班级。请补充班级后重新申请。"],
      ["材料化学 张三", "仅填写了专业或学院，未填写班级。请补充班级后重新申请。"],
      ["材化0911 张三", "未找到填写的班级。请正确填写班级后重新申请。"],
      ["材化2211", "未识别到姓名。请补充姓名后重新申请。"],
    ])("拒绝理由写明具体原因：%s", (answer, reason) => {
      const result = flexible.evaluate(answer, strict);
      expect(result.action).toBe("reject");
      expect(result.rejectReason).toBe(reason);
    });
  });

  it("配了名单但班级库没加载时，全自动也转人工", () => {
    const result = new JoinRuleEvaluator().evaluate("材化2211 张三", {
      requireClass: false,
      requireName: false,
      opinionEnabled: true,
      mode: "auto_approve",
      allowYears: ["22"],
    });
    expect(result.action).toBe("manual");
  });
});
