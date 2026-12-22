import { ModerationAction, PermissionLevel } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import type { IncomingMessage, RuleMatch } from "../../kernel/models.js";
import type { PermissionService } from "../permissions/permissions.js";
import type {
  EffectiveGroupConfig,
  GroupConfigStore,
} from "../rules/groupConfig.js";
import { RuleEngine } from "./ruleEngine.js";

/** 判定：一条群消息要不要处置、按什么计划处置。这里只读配置，不产生任何副作用。 */

const log = getLogger("message-guard");

/** 执行计划：五个动作互相独立（§B2 多选），记录与执行共用同一份。 */
export interface ModerationPlan {
  readonly recall: boolean;
  readonly mute: boolean;
  readonly kick: boolean;
  readonly blacklist: boolean;
  readonly warn: boolean;
  readonly muteDurationSeconds: number;
}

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
    };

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
  /** 按群缓存的规则引擎，避免每条消息都重建；关键词 / 正则变化时自动失效。 */
  private readonly engines = new Map<
    string,
    {
      keywords: readonly string[];
      regexRules: readonly string[];
      key: string;
      engine: RuleEngine;
    }
  >();

  public constructor(
    private readonly staticRules: RuleEngine,
    private readonly configStore: GroupConfigStore,
    private readonly permissions: PermissionService | undefined,
  ) {}

  public judge(message: IncomingMessage): MessageVerdict {
    const config = this.configStore.get(message.groupId);
    const exemption = this.exemptionFor(message, config);
    if (exemption) {
      log.debug("moderation skipped", {
        groupId: message.groupId,
        userId: message.userId,
        reason: exemption,
      });
      return { hit: false, reason: exemption };
    }
    const engine = this.engineFor(config);
    const matches = engine.evaluate(message.content);
    if (matches.length === 0) {
      return { hit: false, reason: "no_match" };
    }
    const action = RuleEngine.highestOf(matches);
    return { hit: true, action, matches, plan: planFor(action, config), config };
  }

  /** 豁免的消息不警告、不撤回、不处罚，也不写审计。 */
  private exemptionFor(
    { groupId, userId }: IncomingMessage,
    config: EffectiveGroupConfig,
  ): PassReason | undefined {
    if (!config.enabled || !config.wordFilterEnabled) {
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
    const { keywords, regexRules } = config;
    const cached = this.engines.get(config.groupId);
    // 配置没改过时，两份列表还是同一个数组：不用再拼整份关键词去比较
    if (cached?.keywords === keywords && cached.regexRules === regexRules) {
      return cached.engine;
    }
    const key = `${config.keywords.join("\u0000")}\u0001${config.regexRules.join("\u0000")}`;
    if (cached?.key === key) {
      cached.keywords = keywords;
      cached.regexRules = regexRules;
      return cached.engine;
    }
    const engine = new RuleEngine([
      ...this.staticRules.rules,
      ...RuleEngine.fromKeywords(config.keywords).rules,
      ...RuleEngine.fromRegex(config.regexRules).rules,
    ]);
    this.engines.set(config.groupId, { keywords, regexRules, key, engine });
    return engine;
  }
}
