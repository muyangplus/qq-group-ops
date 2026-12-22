import {
  ModerationAction,
  RiskLevel,
} from "../../kernel/enums.js";
import type { RuleMatch } from "../../kernel/models.js";
import {
  compileKeyword,
  type Keyword,
  type KeywordHit,
  KeywordText,
} from "./keywordMatcher.js";

const ACTION_PRIORITY: Record<ModerationAction, number> = {
  [ModerationAction.Allow]: 0,
  [ModerationAction.Warn]: 1,
  [ModerationAction.Review]: 2,
  [ModerationAction.Recall]: 3,
  [ModerationAction.Mute]: 4,
  [ModerationAction.Kick]: 5,
};

export interface ModerationRule {
  ruleId: string;
  pattern: string;
  action?: ModerationAction;
  reason?: string;
  risk?: RiskLevel;
  isRegex?: boolean;
  enabled?: boolean;
  caseSensitive?: boolean;
  /** 例外词：关键词出现在这些词里面时不算命中（只对关键词生效，正则不看）。 */
  exceptions?: readonly string[];
}

interface ResolvedRule {
  ruleId: string;
  pattern: string;
  action: ModerationAction;
  reason: string;
  risk: RiskLevel;
  isRegex: boolean;
  enabled: boolean;
  caseSensitive: boolean;
  exceptions: readonly string[];
  /** 预先算好的关键词；不区分大小写时已转成小写。 */
  keyword: Keyword;
}

export class RuleEngine {
  private readonly resolvedRules: readonly ResolvedRule[];
  private readonly compiled = new Map<string, RegExp>();

  public constructor(rules: readonly ModerationRule[] = []) {
    this.resolvedRules = rules.map((rule) => {
      const fold = (text: string): string =>
        rule.caseSensitive ? text : text.toLowerCase();
      return {
        ruleId: rule.ruleId,
        pattern: rule.pattern,
        action: rule.action ?? ModerationAction.Warn,
        reason: rule.reason ?? "命中规则",
        risk: rule.risk ?? RiskLevel.Medium,
        isRegex: rule.isRegex ?? false,
        enabled: rule.enabled ?? true,
        caseSensitive: rule.caseSensitive ?? false,
        exceptions: (rule.exceptions ?? []).map(fold),
        keyword: compileKeyword(fold(rule.pattern)),
      };
    });

    for (const rule of this.resolvedRules) {
      if (!rule.isRegex) {
        continue;
      }
      try {
        this.compiled.set(
          rule.ruleId,
          // 与写入校验（`requireValidRegex`）用同一套标志：`i` 默认不区分大小写，`u` 保证
          // `\p{Han}` 这类只有 unicode 模式成立的写法真能生效（曾经校验带 u、编译丢 u）。
          new RegExp(rule.pattern, rule.caseSensitive ? "u" : "iu"),
        );
      } catch (error) {
        throw new Error(
          `invalid regex for rule ${JSON.stringify(rule.ruleId)}: ${JSON.stringify(rule.pattern)}`,
          { cause: error },
        );
      }
    }
  }

  public get rules(): readonly ResolvedRule[] {
    return this.resolvedRules;
  }

  /**
   * 命中的规则。一条明确的命中都没有、只有疑似时，返回疑似的那些：
   * `suspect` 为真、动作是「转人工看」。
   */
  public evaluate(content: string): RuleMatch[] {
    const matches: RuleMatch[] = [];
    const suspects: RuleMatch[] = [];
    const original = new KeywordText(content);
    const lowered = new KeywordText(content.toLowerCase());
    for (const rule of this.resolvedRules) {
      const hit = rule.enabled
        ? this.match(rule, content, original, lowered)
        : "none";
      if (hit === "none") {
        continue;
      }
      if (hit === "suspect") {
        suspects.push({
          ruleId: rule.ruleId,
          pattern: rule.pattern,
          action: ModerationAction.Review,
          reason: `疑似${rule.reason}（夹在两个词中间，没有处理）`,
          risk: RiskLevel.Low,
          suspect: true,
        });
        continue;
      }
      matches.push({
        ruleId: rule.ruleId,
        pattern: rule.pattern,
        action: rule.action,
        reason: rule.reason,
        risk: rule.risk,
      });
    }
    return matches.length > 0 ? matches : suspects;
  }

  public highestAction(content: string): ModerationAction {
    return RuleEngine.highestOf(this.evaluate(content));
  }

  /** 一组命中里最重的动作；没有命中时放行。 */
  public static highestOf(matches: readonly RuleMatch[]): ModerationAction {
    if (matches.length === 0) {
      return ModerationAction.Allow;
    }
    return matches.reduce((highest, match) =>
      ACTION_PRIORITY[match.action] > ACTION_PRIORITY[highest.action] ? match : highest,
    ).action;
  }

  public static fromKeywords(
    keywords: readonly string[],
    options: {
      action?: ModerationAction;
      risk?: RiskLevel;
      exceptions?: readonly string[];
    } = {},
  ): RuleEngine {
    return new RuleEngine(
      keywords
        .filter((keyword) => keyword.length > 0)
        .map((keyword) => ({
          ruleId: `keyword:${keyword}`,
          pattern: keyword,
          action: options.action ?? ModerationAction.Warn,
          reason: `命中关键词：${keyword}`,
          risk: options.risk ?? RiskLevel.Medium,
          exceptions: (options.exceptions ?? []).filter((phrase) =>
            phrase.toLowerCase().includes(keyword.toLowerCase()),
          ),
        })),
    );
  }

  /**
   * §B1：把群配置里的正则规则编译成规则集。
   *
   * 单条非法正则不会让整个引擎抛错（配置可能来自旧数据 / 手工改库），只跳过该条；
   * `/rules set|add regex` 在写入前已经用 `requireValidRegex` 校验过。
   */
  public static fromRegex(
    patterns: readonly string[],
    options: { action?: ModerationAction; risk?: RiskLevel } = {},
  ): RuleEngine {
    const valid: ModerationRule[] = [];
    for (const raw of patterns) {
      const pattern = raw.trim();
      if (pattern.length === 0) {
        continue;
      }
      try {
        new RegExp(pattern, "iu");
      } catch {
        continue;
      }
      valid.push({
        ruleId: `regex:${pattern}`,
        pattern,
        action: options.action ?? ModerationAction.Warn,
        reason: `命中正则：${pattern}`,
        risk: options.risk ?? RiskLevel.Medium,
        isRegex: true,
      });
    }
    return new RuleEngine(valid);
  }

  private match(
    rule: ResolvedRule,
    content: string,
    original: KeywordText,
    lowered: KeywordText,
  ): KeywordHit {
    if (rule.isRegex) {
      return this.compiled.get(rule.ruleId)?.test(content) ? "hit" : "none";
    }
    return (rule.caseSensitive ? original : lowered).find(
      rule.keyword,
      rule.exceptions,
    );
  }
}
