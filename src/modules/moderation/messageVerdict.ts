import {
  ModerationAction,
  PermissionLevel,
  RiskLevel,
} from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { IncomingMessage, RuleMatch } from "../../kernel/models.js";
import type { PermissionService } from "../permissions/permissions.js";
import type {
  EffectiveGroupConfig,
  GroupConfigStore,
} from "../rules/groupConfig.js";
import type { PunishActions } from "../rules/groupConfigCore.js";
import { type AdFinding, detectAds } from "./adDetector.js";
import { type Escalation, escalationFor } from "./escalation.js";
import { FloodTracker } from "./floodTracker.js";
import { RuleEngine } from "./ruleEngine.js";

/**
 * 判定：一条群消息要不要处置、按什么计划处置。
 *
 * 关键词 / 正则、刷屏、广告分开判断，同时命中时处理取并集；最后再看要不要按屡犯加重。
 * 除了刷屏要在内存里数数，不产生任何副作用。
 */

const log = getLogger("message-guard");

/** 执行计划：五个动作互相独立（§B2 多选），记录与执行共用同一份。 */
export interface ModerationPlan {
  readonly recall: boolean;
  readonly mute: boolean;
  readonly kick: boolean;
  readonly blacklist: boolean;
  readonly warn: boolean;
  readonly muteDurationSeconds: number;
  /** 同一波刷屏里更早的消息，跟着一起撤回。 */
  readonly earlierMessageIds?: readonly string[];
}

const NO_ACTION: ModerationPlan = {
  recall: false,
  mute: false,
  kick: false,
  blacklist: false,
  warn: false,
  muteDurationSeconds: 0,
};

/** 同一波刷屏的后续消息：只撤回。 */
const TAIL_PLAN: ModerationPlan = { ...NO_ACTION, recall: true };

/** 放行原因：群关闭了审查 / 审核员豁免 / 白名单 / 没有命中。 */
export type PassReason = "disabled" | "exempt" | "whitelisted" | "no_match";

export type MessageVerdict =
  | { readonly hit: false; readonly reason: PassReason }
  | {
      readonly hit: true;
      readonly action: ModerationAction;
      readonly matches: readonly RuleMatch[];
      readonly plan: ModerationPlan;
      readonly config: EffectiveGroupConfig;
      /** 命中的是哪几类；群里的通知只能写这个，不能写具体规则。 */
      readonly kinds: readonly string[];
      readonly source: ViolationSource;
      /** 开了屡犯加重时：这是第几次。 */
      readonly escalation?: Escalation;
      /** 刚处理过的同一波刷屏：只补撤回，不再建记录、不再发通知。 */
      readonly tail?: boolean;
    };

/** 处罚记录的来源：关键词 / 正则、刷屏、广告。 */
export type ViolationSource = "keyword" | "flood" | "ad";

/** 判定要用、但属于别的模块的数据；没给的那一项按查不到处理。 */
export interface VerdictLookups {
  /** 统计期内仍然有效的违规时间。 */
  readonly offensesSince?:
    | ((groupId: string, userId: string, since: Date) => readonly Date[])
    | undefined;
  /** 最近一次进群的时间。 */
  readonly joinedAt?:
    | ((groupId: string, userId: string) => Date | undefined)
    | undefined;
  /** 是不是机器人自己管的群的群号。 */
  readonly isKnownGroupNumber?: ((groupNumber: string) => boolean) | undefined;
}

const DAY_MS = 86_400_000;

/** 一类规则的判定结果。 */
interface Violation {
  readonly source: ViolationSource;
  readonly kinds: readonly string[];
  readonly action: ModerationAction;
  readonly matches: readonly RuleMatch[];
  readonly plan: ModerationPlan;
}


/** 刷屏和广告：处理完全按群里勾选的来。 */
function planOf(actions: PunishActions, muteDurationSeconds: number): ModerationPlan {
  const { recall, mute, kick, blacklist } = actions;
  return {
    recall,
    mute,
    kick,
    blacklist,
    warn: actions.warn || recall || mute || kick || blacklist,
    muteDurationSeconds,
  };
}

/** 几类规则同时命中：处理取并集。 */
function mergePlans(plans: readonly ModerationPlan[]): ModerationPlan {
  const any = (key: "recall" | "mute" | "kick" | "blacklist" | "warn") =>
    plans.some((plan) => plan[key]);
  return {
    recall: any("recall"),
    mute: any("mute"),
    kick: any("kick"),
    blacklist: any("blacklist"),
    warn: any("warn"),
    muteDurationSeconds: Math.max(...plans.map((plan) => plan.muteDurationSeconds)),
    earlierMessageIds: plans.flatMap((plan) => plan.earlierMessageIds ?? []),
  };
}

/** 屡犯加重：撤回照旧，警告 / 禁言 / 踢出改由次数决定，也不会自动拉黑。 */
function escalatePlan(plan: ModerationPlan, { step }: Escalation): ModerationPlan {
  return {
    ...plan,
    mute: step.kind === "mute",
    kick: step.kind === "kick",
    blacklist: false,
    warn: true,
    muteDurationSeconds:
      step.kind === "mute" ? step.seconds : plan.muteDurationSeconds,
  };
}

/** 计划里最重的动作，写进审计。 */
function actionOf(plan: ModerationPlan): ModerationAction {
  if (plan.kick) {
    return ModerationAction.Kick;
  }
  if (plan.mute) {
    return ModerationAction.Mute;
  }
  return plan.recall ? ModerationAction.Recall : ModerationAction.Warn;
}

function violationMatch(
  ruleId: string,
  reason: string,
  action: ModerationAction,
  suspect = false,
): RuleMatch {
  return {
    ruleId,
    pattern: "",
    action,
    reason,
    risk: suspect ? RiskLevel.Low : RiskLevel.Medium,
    ...(suspect ? { suspect } : {}),
  };
}

/** 把规则动作与群配置折成执行计划：静态规则自带的动作与群里勾选的取并集。 */
export function planFor(
  action: ModerationAction,
  { punishActions, muteDurationSeconds }: EffectiveGroupConfig,
): ModerationPlan {
  const recall = punishActions.recall || action === ModerationAction.Recall;
  const mute = punishActions.mute || action === ModerationAction.Mute;
  const kick = punishActions.kick || action === ModerationAction.Kick;
  const { blacklist } = punishActions;
  return {
    recall,
    mute,
    kick,
    blacklist,
    // 有任何一个处置动作就发警告卡；只勾「警告」时也发
    warn: punishActions.warn || recall || mute || kick || blacklist,
    muteDurationSeconds,
  };
}

export class MessageJudge {
  /** 按群缓存的规则引擎，避免每条消息都重建；关键词 / 例外词 / 正则变化时自动失效。 */
  private readonly engines = new Map<
    string,
    {
      keywords: readonly string[];
      keywordExceptions: readonly string[];
      regexRules: readonly string[];
      key: string;
      engine: RuleEngine;
    }
  >();

  private readonly flood = new FloodTracker();

  public constructor(
    private readonly staticRules: RuleEngine,
    private readonly configStore: GroupConfigStore,
    private readonly permissions: PermissionService | undefined,
    private readonly lookups: VerdictLookups = {},
  ) {}

  public judge(message: IncomingMessage): MessageVerdict {
    const config = this.configStore.getAt(message.groupId, message.receivedAt);
    const exemption = this.exemptionFor(message, config);
    if (exemption) {
      log.debug("moderation skipped", {
        groupId: message.groupId,
        userId: message.userId,
        reason: exemption,
      });
      return { hit: false, reason: exemption };
    }
    // 刷屏要先数：这条消息就算命中了别的规则，也得计进去
    const flood = this.checkFlood(message, config);
    const found = [
      this.checkRules(message, config),
      flood === "tail" ? undefined : flood,
      this.checkAds(message, config),
    ].filter((violation) => violation !== undefined);
    // 只要有一类是明确命中，疑似的就不提了
    const certain = found.filter(({ matches }) =>
      matches.some((match) => !match.suspect),
    );
    const violations = certain.length > 0 ? certain : found;
    if (flood === "tail" && certain.length === 0) {
      return tailVerdict(config);
    }
    const [first] = violations;
    if (!first) {
      return { hit: false, reason: "no_match" };
    }
    const matches = violations.flatMap((violation) => violation.matches);
    const plan = mergePlans([
      ...violations.map((violation) => violation.plan),
      // 刷屏的后续消息又命中了别的规则：该撤回的照样撤回
      ...(flood === "tail" ? [TAIL_PLAN] : []),
    ]);
    const base = {
      hit: true,
      matches,
      config,
      kinds: violations.flatMap((violation) => violation.kinds),
      source: first.source,
    } as const;
    // 全是疑似时计划里没有动作，仍然是「转人工」
    const action =
      (violations.length === 1 && flood !== "tail") || certain.length === 0
        ? first.action
        : actionOf(plan);
    const escalation = this.escalationOf(message, config, action, plan);
    if (!escalation) {
      return { ...base, action, plan };
    }
    const escalated = escalatePlan(plan, escalation);
    return { ...base, action: actionOf(escalated), plan: escalated, escalation };
  }

  /** 关键词与正则。 */
  private checkRules(
    { content }: IncomingMessage,
    config: EffectiveGroupConfig,
  ): Violation | undefined {
    if (!config.wordFilterEnabled || content.trim().length === 0) {
      return undefined;
    }
    const matches = this.engineFor(config).evaluate(content);
    if (matches.length === 0) {
      return undefined;
    }
    const action = RuleEngine.highestOf(matches);
    // 只有疑似命中：不处罚、不警告，只留一条待处理的审计
    const plan = matches.every((match) => match.suspect)
      ? NO_ACTION
      : planFor(action, config);
    return { source: "keyword", kinds: [], action, matches, plan };
  }

  private checkFlood(
    message: IncomingMessage,
    config: EffectiveGroupConfig,
  ): Violation | "tail" | undefined {
    if (!config.floodEnabled || message.fromStaff) {
      return undefined;
    }
    const result = this.flood.observe(message, {
      maxMessages: config.floodMaxMessages,
      windowSeconds: config.floodWindowSeconds,
      maxRepeats: config.floodMaxRepeats,
    });
    switch (result.kind) {
      case "none":
        return undefined;
      case "tail":
        return config.floodActions.recall ? "tail" : undefined;
      case "flood": {
        const plan = {
          ...planOf(config.floodActions, config.muteDurationSeconds),
          // 刷屏没勾「撤回」时不能带上：同时命中的关键词要撤回的只是当前这条
          earlierMessageIds: config.floodActions.recall ? result.earlierIds : [],
        };
        const action = actionOf(plan);
        return {
          source: "flood",
          kinds: ["刷屏"],
          action,
          matches: [violationMatch("flood", `刷屏：${result.reason}`, action)],
          plan,
        };
      }
    }
  }

  private checkAds(
    message: IncomingMessage,
    config: EffectiveGroupConfig,
  ): Violation | undefined {
    const { blockLinks, blockGroupNumbers, blockCards } = config;
    if (
      message.fromStaff ||
      !(blockLinks || blockGroupNumbers || blockCards)
    ) {
      return undefined;
    }
    const findings = detectAds(message, config, this.lookups.isKnownGroupNumber);
    if (findings.length === 0 || !this.isAdTarget(message, config)) {
      return undefined;
    }
    const suspect = findings.every((finding) => finding.suspect);
    const plan = suspect
      ? NO_ACTION
      : planOf(config.adActions, config.muteDurationSeconds);
    const action = suspect ? ModerationAction.Review : actionOf(plan);
    return {
      source: "ad",
      kinds: [...new Set(findings.map((finding) => finding.kind))],
      action,
      matches: [
        violationMatch("ad", describeFindings(findings, suspect), action, suspect),
      ],
      plan,
    };
  }

  /** 「只查新人」：查不到进群时间的当作老成员，不处理。 */
  private isAdTarget(
    { groupId, userId, receivedAt }: IncomingMessage,
    { adNewcomerDays }: EffectiveGroupConfig,
  ): boolean {
    if (adNewcomerDays === 0) {
      return true;
    }
    const joinedAt = this.lookups.joinedAt?.(groupId, userId);
    return (
      joinedAt !== undefined &&
      receivedAt.getTime() - joinedAt.getTime() < adNewcomerDays * DAY_MS
    );
  }

  /** 没开、只转人工、本来就不处理、或者是 QQ 群管理员时，不加重。 */
  private escalationOf(
    { groupId, userId, fromStaff, receivedAt }: IncomingMessage,
    { escalationEnabled, escalationDays, escalationSteps }: EffectiveGroupConfig,
    action: ModerationAction,
    plan: ModerationPlan,
  ): Escalation | undefined {
    const { offensesSince } = this.lookups;
    if (
      !escalationEnabled ||
      !offensesSince ||
      fromStaff ||
      action === ModerationAction.Review ||
      !plan.warn
    ) {
      return undefined;
    }
    const since = new Date(receivedAt.getTime() - escalationDays * DAY_MS);
    return escalationFor(
      offensesSince(groupId, userId, since),
      receivedAt,
      escalationSteps,
    );
  }

  /** 豁免的消息不警告、不撤回、不处罚，也不写审计。 */
  private exemptionFor(
    { groupId, userId }: IncomingMessage,
    config: EffectiveGroupConfig,
  ): PassReason | undefined {
    if (!config.enabled || !checksAnything(config)) {
      return "disabled";
    }
    if (
      this.permissions?.meetsInGroup(userId, groupId, PermissionLevel.Moderator)
    ) {
      return "exempt";
    }
    return config.userWhitelist.includes(userId) ? "whitelisted" : undefined;
  }

  /** 静态规则 + 本群关键词 + 本群正则（§B1）合并成一个引擎。 */
  private engineFor(config: EffectiveGroupConfig): RuleEngine {
    const { keywords, keywordExceptions, regexRules } = config;
    const cached = this.engines.get(config.groupId);
    // 配置没改过时，几份列表还是同一个数组：不用再拼整份关键词去比较
    if (
      cached?.keywords === keywords &&
      cached.keywordExceptions === keywordExceptions &&
      cached.regexRules === regexRules
    ) {
      return cached.engine;
    }
    const key = [keywords, keywordExceptions, regexRules]
      .map((items) => items.join("\u0000"))
      .join("\u0001");
    if (cached?.key === key) {
      cached.keywords = keywords;
      cached.keywordExceptions = keywordExceptions;
      cached.regexRules = regexRules;
      return cached.engine;
    }
    const engine = new RuleEngine([
      ...this.staticRules.rules,
      ...RuleEngine.fromKeywords(keywords, { exceptions: keywordExceptions }).rules,
      ...RuleEngine.fromRegex(regexRules).rules,
    ]);
    this.engines.set(config.groupId, {
      keywords,
      keywordExceptions,
      regexRules,
      key,
      engine,
    });
    return engine;
  }
}

function checksAnything(config: EffectiveGroupConfig): boolean {
  return (
    config.wordFilterEnabled ||
    config.floodEnabled ||
    config.blockLinks ||
    config.blockGroupNumbers ||
    config.blockCards
  );
}

function tailVerdict(config: EffectiveGroupConfig): MessageVerdict {
  const action = ModerationAction.Recall;
  return {
    hit: true,
    action,
    matches: [violationMatch("flood", "刷屏：同一波的后续消息，只撤回", action)],
    plan: TAIL_PLAN,
    config,
    kinds: ["刷屏"],
    source: "flood",
    tail: true,
  };
}

/** `外部链接：evil.example；群号`；疑似的写明没有处理。 */
function describeFindings(
  findings: readonly AdFinding[],
  suspect: boolean,
): string {
  const labels = new Set(
    findings.map(({ kind, detail }) => (detail ? `${kind}：${detail}` : kind)),
  );
  const text = [...labels].slice(0, 3).join("；");
  return suspect ? `疑似${text}（拿不准，没有处理）` : text;
}
