import type { CardButton } from "../../bot/cardTemplate.js";
import { cardFromText, type CardResult } from "../../bot/commandKit.js";
import type { RulesContext } from "./context.js";
import { DEFAULT_GROUP_ID } from "./groupConfigCore.js";
import { type RosterMode, type RuleField, ruleFieldLabel } from "./ruleFields.js";

/** 规则子卡共用的外壳、继承说明与分页。 */

/** 渲染一张子卡需要的参数；权限在 `rulesPanelCard` 入口已经校验过。 */
export interface RulePanelRequest {
  readonly groupId: string;
  /** 操作结果提示（可含首行 @），写在正文最上面。 */
  readonly notice: string | undefined;
  readonly page: number;
  /** 只有名单筛选子卡使用。 */
  readonly mode: RosterMode;
}

/** 子卡的统一外壳：标题 + 提示 + 正文行 + 按钮，页脚标明是哪个群。 */
export function rulePanelCard(
  ctx: RulesContext,
  { groupId, notice }: RulePanelRequest,
  title: string,
  body: readonly string[],
  rows: readonly (readonly CardButton[])[],
): CardResult {
  const isGlobal = groupId === DEFAULT_GROUP_ID;
  return cardFromText(
    isGlobal ? `${title}（全局）` : title,
    [
      ...(isGlobal ? ["**全局默认规则**：仅影响未单独覆盖该字段的群。"] : []),
      ...ctx.helpers.renderNotice(notice),
      ...body,
    ].join("\n"),
    {
      rows,
      footer: [
        isGlobal ? "全局规则仅全局超管可改。" : groupFooter(ctx, groupId),
      ],
    },
  );
}

export function groupFooter(ctx: RulesContext, groupId: string): string {
  return `本群：${ctx.helpers.displayGroup(groupId)}`;
}

/** 字段取值的来源说明。 */
export function overrideLabel(
  ctx: RulesContext,
  groupId: string,
  field: RuleField,
): string {
  return ctx.configStore.overriddenFields(groupId).has(field)
    ? "本群覆盖"
    : "继承全局";
}

/** 正文里的「**字段**：继承全局 / 本群覆盖」。 */
export function ruleInheritanceLine(
  ctx: RulesContext,
  groupId: string,
  field: RuleField,
): string {
  return `**${ruleFieldLabel(field)}**：${overrideLabel(ctx, groupId, field)}`;
}

export interface Page<T> {
  readonly items: readonly T[];
  /** 收敛到有效范围后的页码（从 1 开始）。 */
  readonly page: number;
  readonly pageCount: number;
  /** 本页第一项在整个列表里的下标。 */
  readonly offset: number;
}

export function paginate<T>(
  all: readonly T[],
  requested: number,
  pageSize: number,
): Page<T> {
  const pageCount = Math.max(1, Math.ceil(all.length / pageSize));
  const page = Math.min(Math.max(requested, 1), pageCount);
  const offset = (page - 1) * pageSize;
  return { items: all.slice(offset, offset + pageSize), page, pageCount, offset };
}
