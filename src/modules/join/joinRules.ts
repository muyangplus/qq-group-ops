import { JoinDecisionMode } from "../../kernel/enums.js";
import type { ClassAliasService } from "../profile/classAliases.js";
import type { EffectiveGroupConfig } from "../rules/groupConfig.js";
import type { MemberRoster } from "../profile/memberRoster.js";
import { renderJoinOpinion } from "./joinOpinion.js";

export { JoinDecisionMode };

export type JoinAction = "approve" | "reject" | "manual";

export interface JoinRuleSettings {
  mode: JoinDecisionMode;
  requireClass: boolean;
  requireName: boolean;
  /** 可选的额外正则要求（对原始答案求值）。 */
  answerPattern?: string | undefined;
  /** 学院白名单（命中班级库里的学院才能通过）。 */
  allowColleges?: readonly string[] | undefined;
  /** 学院黑名单。 */
  denyColleges?: readonly string[] | undefined;
  /** 年级白名单（班级库四位年份与面板两位写法都接受）。 */
  allowYears?: readonly string[] | undefined;
  /** 年级黑名单。 */
  denyYears?: readonly string[] | undefined;
  /** 人工审核时是否给出审核意见。 */
  opinionEnabled: boolean;
}

export interface JoinEvaluation {
  /** 是否满足全部已配置的要求。 */
  matched: boolean;
  className?: string | undefined;
  name?: string | undefined;
  major?: string | undefined;
  college?: string | undefined;
  year?: string | undefined;
  /** 缺少或不符合的项。 */
  missing: string[];
  /** 规则自身有问题（例如正则写错、没配置任何要求）。 */
  configIssue?: string | undefined;
  action: JoinAction;
  /** 审核意见；未开启或无需人工审核时为空字符串。 */
  opinion: string;
  /**
   * 自动拒绝时写给**申请人**的理由。
   *
   * 只说缺什么、怎么改；不带审核意见，也不带自定义正则（否则等于把答案告诉对方）。
   */
  rejectReason: string;
}

/**
 * 入群审核规则评估。
 *
 * 规则来源：群配置的 `joinDecisionMode` + `joinRequireClass` / `joinRequireName` /
 * `joinAnswerPattern`。班级来自 `pnpm class:index` 生成的班级库。
 */
export class JoinRuleEvaluator {
  private roster: MemberRoster | undefined;
  private aliases: ClassAliasService | undefined;

  public constructor(roster?: MemberRoster) {
    this.roster = roster;
  }

  /** 班级库是异步加载的，运行时可后置注入。 */
  public setRoster(roster: MemberRoster | undefined): void {
    this.roster = roster;
  }

  /** 别名表同样是运行时可后置注入；回答里写别名也能命中班级。 */
  public setAliases(aliases: ClassAliasService | undefined): void {
    this.aliases = aliases;
  }

  public get rosterAvailable(): boolean {
    return this.roster !== undefined;
  }

  public evaluate(answer: string, settings: JoinRuleSettings): JoinEvaluation {
    const recognized = this.recognize(answer);
    const pattern = settings.answerPattern?.trim() ?? "";
    const lists = rosterLists(settings);
    const hasLists = Object.values(lists).some((list) => list.length > 0);
    const hasRequirements =
      settings.requireClass ||
      settings.requireName ||
      pattern.length > 0 ||
      hasLists;

    const missing: string[] = [];
    let configIssue: string | undefined;
    if (settings.requireClass && !recognized.className) {
      missing.push("班级");
    }
    if (settings.requireName && !recognized.name) {
      missing.push("姓名");
    }
    if (pattern.length > 0) {
      const check = checkPattern(pattern, answer);
      missing.push(...check.missing);
      configIssue = check.configIssue;
    }
    // 名单是硬约束：命中黑名单或不在白名单内一律拒绝，不能被自动通过类模式绕过
    const violations =
      this.roster && hasLists ? listViolations(lists, recognized) : [];
    missing.push(...violations);
    if (!this.roster && (settings.requireClass || hasLists)) {
      configIssue = "班级库未加载（请先运行 pnpm class:index）";
      if (hasLists) {
        missing.push("学院 / 年级（班级库未加载）");
      }
    }
    if (
      configIssue === undefined &&
      !hasRequirements &&
      settings.mode !== JoinDecisionMode.Manual &&
      settings.mode !== JoinDecisionMode.AutoApprove
    ) {
      configIssue =
        "未配置入群审核规则（joinRequireClass / joinRequireName / joinAnswerPattern 都未设置）";
    }

    const matched = configIssue === undefined && missing.length === 0;
    const action =
      violations.length > 0 && settings.mode !== JoinDecisionMode.Manual
        ? "reject"
        : decide(settings.mode, matched, configIssue);
    const result = {
      matched,
      ...recognized,
      missing,
      ...(configIssue !== undefined ? { configIssue } : {}),
      action,
    };
    return {
      ...result,
      opinion: settings.opinionEnabled
        ? renderJoinOpinion(answer, { ...result, hasRequirements })
        : "",
      rejectReason:
        action === "reject"
          ? applicantRejectReason(settings, recognized, {
              violated: violations.length > 0,
              hasLists,
            })
          : "",
    };
  }

  /** 从回答里识别班级与姓名。别名先展开成规范名（自定义正则仍匹配原始回答）。 */
  private recognize(answer: string): Recognition {
    const expanded =
      this.aliases?.expand(answer, ["class", "college"]) ?? answer;
    const match = this.roster?.findClassIn(expanded);
    return {
      className: match?.className,
      name: this.roster?.extractName(expanded, match?.className),
      major: match?.info?.major,
      college: match?.info?.college,
      year: match?.info?.year,
    };
  }
}

type Recognition = Pick<
  JoinEvaluation,
  "className" | "name" | "major" | "college" | "year"
>;

type RosterLists = Record<
  "allowColleges" | "denyColleges" | "allowYears" | "denyYears",
  readonly string[]
>;

function rosterLists(settings: JoinRuleSettings): RosterLists {
  return {
    allowColleges: settings.allowColleges ?? [],
    denyColleges: settings.denyColleges ?? [],
    allowYears: settings.allowYears ?? [],
    denyYears: settings.denyYears ?? [],
  };
}

function checkPattern(
  pattern: string,
  answer: string,
): { missing: string[]; configIssue?: string } {
  try {
    return new RegExp(pattern, "u").test(answer)
      ? { missing: [] }
      : { missing: [`自定义规则 /${pattern}/`] };
  } catch (error) {
    return {
      missing: ["自定义规则（配置错误）"],
      configIssue: `自定义规则不是合法正则：${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

function applicantRejectReason(
  settings: JoinRuleSettings,
  recognized: Recognition,
  { violated, hasLists }: { violated: boolean; hasLists: boolean },
): string {
  const absent = [
    ...((settings.requireClass || (violated && hasLists)) &&
    !recognized.className
      ? ["班级"]
      : []),
    ...(settings.requireName && !recognized.name ? ["姓名"] : []),
  ];
  if (absent.length > 0) {
    return `回答里没有识别到${absent.join("和")}，请写完整后重新申请。`;
  }
  if (violated) {
    return "你的学院或年级不在本群的允许范围内。";
  }
  return "回答不符合本群的入群要求。";
}

/** 学院 / 年级取自班级库，只有识别到班级才有值。 */
function listViolations(
  lists: RosterLists,
  { college = "", year = "" }: Recognition,
): string[] {
  const inColleges = (list: readonly string[]): boolean =>
    college.length > 0 && list.some((value) => sameText(value, college));
  const inYears = (list: readonly string[]): boolean =>
    year.length > 0 && list.some((value) => sameYear(value, year));
  const violations: string[] = [];
  if (inColleges(lists.denyColleges)) {
    violations.push(`学院黑名单（${college}）`);
  }
  if (lists.allowColleges.length > 0 && !inColleges(lists.allowColleges)) {
    violations.push(
      college.length > 0
        ? `学院白名单（不含 ${college}）`
        : "学院白名单（班级库未识别到学院）",
    );
  }
  if (inYears(lists.denyYears)) {
    violations.push(`年级黑名单（${year}）`);
  }
  if (lists.allowYears.length > 0 && !inYears(lists.allowYears)) {
    violations.push(
      year.length > 0
        ? `年级白名单（不含 ${year}）`
        : "年级白名单（班级库未识别到年级）",
    );
  }
  return violations;
}

/** 规则缺失或写错（`configIssue`）时不能猜，除纯自动通过外一律转人工。 */
function decide(
  mode: JoinDecisionMode,
  matched: boolean,
  configIssue: string | undefined,
): JoinAction {
  if (mode === JoinDecisionMode.AutoApprove) {
    return "approve";
  }
  if (configIssue !== undefined) {
    return "manual";
  }
  switch (mode) {
    case JoinDecisionMode.ApproveOnMatch:
      return matched ? "approve" : "manual";
    case JoinDecisionMode.RejectOnMatch:
      return matched ? "reject" : "manual";
    case JoinDecisionMode.RejectOnMismatch:
      return matched ? "manual" : "reject";
    default:
      return "manual";
  }
}

/** 名单条目比较：去空白、忽略大小写。 */
function sameText(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/** 年级比较：班级库存四位（`2022`）、规则面板存两位（`22`），两者视为同一年级。 */
function sameYear(left: string, right: string): boolean {
  const digits = (value: string): string => value.replace(/\D/gu, "");
  const a = digits(left);
  const b = digits(right);
  if (a.length >= 2 && b.length >= 2) {
    return a.slice(-2) === b.slice(-2);
  }
  return left.trim() === right.trim();
}

/**
 * 用群配置的入群规则字段评估一次申请。
 *
 * `/pending` 审核意见与推送卡片共用这段映射，避免两处参数写歪。
 */
export function evaluateConfiguredJoinRules(
  evaluator: JoinRuleEvaluator,
  config: EffectiveGroupConfig,
  answer: string,
  opinionEnabled = true,
): JoinEvaluation {
  return evaluator.evaluate(answer, {
    mode: config.joinDecision,
    requireClass: config.joinRequireClass,
    requireName: config.joinRequireName,
    answerPattern: config.joinAnswerPattern,
    allowColleges: config.allowColleges,
    denyColleges: config.denyColleges,
    allowYears: config.allowYears,
    denyYears: config.denyYears,
    opinionEnabled,
  });
}
