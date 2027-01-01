import { type CommandResult, formatError, normalize } from "../../bot/commandKit.js";
import { getLogger } from "../../kernel/logger.js";
import type { RulesContext } from "./context.js";
import {
  DEFAULT_GROUP_ID,
  type GroupConfigOverride,
} from "./groupConfigCore.js";
import { canManageRules } from "./ruleAccess.js";
import {
  RULE_KEYWORD_MAX_LENGTH,
  RULE_LIST_MAX_COUNT,
  RULE_REGEX_MAX_LENGTH,
  ruleFieldLabel,
} from "./ruleFields.js";
import { formatGlobalRules, formatRules } from "./ruleOverviewCards.js";
import { parseRuleSetting, requireValidRegex } from "./ruleParsing.js";
import {
  GLOBAL_RULES_DENIED,
  GLOBAL_RULES_SET_USAGE,
  RULES_ADD_USAGE,
  RULES_DEL_USAGE,
  RULES_SET_USAGE,
} from "./ruleUsage.js";

/** 规则的文本修改：`/rules set|add|del`，按钮开关也走 {@link setRule}。 */

const log = getLogger("admin-commands");

/** 一次修改的目标：改哪个群（或 `__default__`）的哪个字段，值是什么。 */
export interface RuleEdit {
  groupId: string;
  field: string;
  value: string;
}

/** 逐条增删的列表字段（例外词 / 正则 / 白名单）。 */
export type RuleListField =
  | "keywordExceptions"
  | "regexRules"
  | "userWhitelist";

const RULE_LIST_FIELDS = new Map<string, RuleListField>(Object.entries({
  exception: "keywordExceptions",
  exceptions: "keywordExceptions",
  keywordexceptions: "keywordExceptions",
  例外词: "keywordExceptions",
  regex: "regexRules",
  regexrules: "regexRules",
  正则: "regexRules",
  正则规则: "regexRules",
  whitelist: "userWhitelist",
  userwhitelist: "userWhitelist",
  白名单: "userWhitelist",
  用户白名单: "userWhitelist",
} as const));

const KEYWORD_FIELDS = ["keyword", "keywords", "关键词"];

export function listFieldOf(field: string): RuleListField | undefined {
  return RULE_LIST_FIELDS.get(normalize(field));
}

/** 整组替换某个列表字段的覆盖。 */
export function listOverride(
  groupId: string,
  field: keyof GroupConfigOverride,
  items: readonly string[],
): GroupConfigOverride {
  return { groupId, [field]: items } as GroupConfigOverride;
}

const failure = (text: string): CommandResult => ({ ok: false, text });

const MANAGE_DENIED = failure("权限不足：需要群管理员或以上权限。");

/** 设置一个字段（整值替换）；全局默认规则只有平台超管能改。 */
export function setRule(
  ctx: RulesContext,
  userId: string,
  { groupId, field, value }: RuleEdit,
): CommandResult {
  const isGlobal = groupId === DEFAULT_GROUP_ID;
  if (!canManageRules(ctx, userId, groupId)) {
    return isGlobal ? failure(GLOBAL_RULES_DENIED) : MANAGE_DENIED;
  }
  if (!field || !value) {
    return failure(isGlobal ? GLOBAL_RULES_SET_USAGE : RULES_SET_USAGE);
  }
  let override: GroupConfigOverride;
  try {
    override = parseRuleSetting(groupId, field, value.trim(), ctx.configStore);
  } catch (error) {
    return failure(`设置失败：${formatError(error)}`);
  }
  ctx.configStore.setOverride(override, { actorId: userId });
  log.info(isGlobal ? "global rules updated" : "group rules updated", {
    groupId,
    userId,
    field: normalize(field),
  });
  return {
    ok: true,
    text: isGlobal
      ? `已更新全局规则（影响所有未单独覆盖的群）。\n\n${formatGlobalRules(ctx)}`
      : `已更新群规则。\n\n${formatRules(ctx, groupId)}`,
  };
}

/** `/rules add <字段> <值>`：关键词 / 例外词 / 正则 / 白名单逐条追加。 */
export function addRuleEntry(
  ctx: RulesContext,
  userId: string,
  edit: RuleEdit,
): CommandResult {
  if (!canManageRules(ctx, userId, edit.groupId)) {
    return MANAGE_DENIED;
  }
  const value = edit.value.trim();
  const listField = listFieldOf(edit.field);
  if (!value || !(listField || KEYWORD_FIELDS.includes(edit.field))) {
    return failure(RULES_ADD_USAGE);
  }
  return listField
    ? addListEntry(ctx, userId, edit.groupId, listField, value)
    : addKeyword(ctx, userId, edit.groupId, value);
}

/** `/rules del <字段> <值>`：逐条删除；不存在时明确报错，不静默成功。 */
export function deleteRuleEntry(
  ctx: RulesContext,
  userId: string,
  edit: RuleEdit,
): CommandResult {
  if (!canManageRules(ctx, userId, edit.groupId)) {
    return MANAGE_DENIED;
  }
  const value = edit.value.trim();
  const listField = listFieldOf(edit.field);
  if (!value || !(listField || KEYWORD_FIELDS.includes(edit.field))) {
    return failure(RULES_DEL_USAGE);
  }
  return listField
    ? deleteListEntry(ctx, userId, edit.groupId, listField, value)
    : deleteKeyword(ctx, userId, edit.groupId, value);
}

function addKeyword(
  ctx: RulesContext,
  userId: string,
  groupId: string,
  keyword: string,
): CommandResult {
  if (keyword.length > RULE_KEYWORD_MAX_LENGTH) {
    return failure(`关键词单条不能超过 ${RULE_KEYWORD_MAX_LENGTH} 个字符。`);
  }
  const { keywords } = ctx.configStore.get(groupId);
  if (keywords.includes(keyword)) {
    return failure("该关键词已存在。");
  }
  ctx.configStore.setOverride(
    { groupId, keywords: [...keywords, keyword] },
    { actorId: userId },
  );
  log.info("rule keyword added", { targetGroupId: groupId, keyword, userId });
  return keywordsUpdated(ctx, groupId);
}

function deleteKeyword(
  ctx: RulesContext,
  userId: string,
  groupId: string,
  keyword: string,
): CommandResult {
  const { keywords } = ctx.configStore.get(groupId);
  // `#3` 按序号删（按钮填的就是它，词不会出现在群里）；词本身叫 `#3` 时按词删
  const serial = /^#(\d+)$/u.exec(keyword)?.[1];
  const removed = keywords.includes(keyword)
    ? keyword
    : serial !== undefined
      ? keywords[Number(serial) - 1]
      : undefined;
  if (removed === undefined) {
    return failure("该关键词不存在。");
  }
  ctx.configStore.setOverride(
    { groupId, keywords: keywords.filter((item) => item !== removed) },
    { actorId: userId },
  );
  log.info("rule keyword deleted", { targetGroupId: groupId, keyword: removed, userId });
  return keywordsUpdated(ctx, groupId);
}

function keywordsUpdated(ctx: RulesContext, groupId: string): CommandResult {
  const scope = groupId === DEFAULT_GROUP_ID ? "全局规则" : "群规则";
  return {
    ok: true,
    text: `已更新${scope}。\n\n${formatRules(ctx, groupId)}`,
  };
}

function addListEntry(
  ctx: RulesContext,
  userId: string,
  groupId: string,
  field: RuleListField,
  raw: string,
): CommandResult {
  const label = ruleFieldLabel(field);
  const current = ctx.configStore.get(groupId)[field];
  if (current.length >= RULE_LIST_MAX_COUNT) {
    return failure(`${label}最多 ${RULE_LIST_MAX_COUNT} 条。`);
  }
  if (field === "regexRules") {
    if (raw.length > RULE_REGEX_MAX_LENGTH) {
      return failure(`单条正则不能超过 ${RULE_REGEX_MAX_LENGTH} 个字符。`);
    }
    try {
      requireValidRegex(raw, "内容审核正则");
    } catch (error) {
      return failure(`正则不合法：${formatError(error)}`);
    }
  }
  if (field === "keywordExceptions" && raw.length > RULE_KEYWORD_MAX_LENGTH) {
    return failure(`例外词单条不能超过 ${RULE_KEYWORD_MAX_LENGTH} 个字符。`);
  }
  const entry =
    field === "userWhitelist" ? ctx.helpers.resolveUserId(raw) : raw;
  if (!entry) {
    return failure("请提供 QQ号 / #用户短码 / userId。");
  }
  // 只有白名单能写明内容：例外词里包含关键词，和正则一样不能带进回执（可能发在群里）
  const shown = field === "userWhitelist" ? `：${entry}` : "";
  if (current.includes(entry)) {
    return failure(`${label}已存在${shown || "。"}`);
  }
  ctx.configStore.setOverride(listOverride(groupId, field, [...current, entry]), {
    actorId: userId,
  });
  log.info("rule list entry added", { targetGroupId: groupId, field, entry, userId });
  return {
    ok: true,
    text: `已添加${label}${shown || "。"}\n\n${formatRules(ctx, groupId)}`,
  };
}

/** 正则按内容或序号（从 1 开始）删，白名单支持 QQ号 / 短码 / userId。 */
function deleteListEntry(
  ctx: RulesContext,
  userId: string,
  groupId: string,
  field: RuleListField,
  raw: string,
): CommandResult {
  const label = ruleFieldLabel(field);
  const current = ctx.configStore.get(groupId)[field];
  const removed =
    field === "userWhitelist"
      ? current.find((item) => item === (ctx.helpers.resolveUserId(raw) ?? raw))
      : (current.find((item) => item === raw) ??
        (field === "regexRules"
          ? current[Number.parseInt(raw, 10) - 1]
          : undefined));
  if (removed === undefined) {
    return failure(
      field === "regexRules"
        ? "该正则规则不存在，请先查看编号。"
        : field === "userWhitelist"
          ? `${label}中不存在：${raw}`
          : `不存在该${label}。`,
    );
  }
  ctx.configStore.setOverride(
    listOverride(groupId, field, current.filter((item) => item !== removed)),
    { actorId: userId },
  );
  log.info("rule list entry removed", { targetGroupId: groupId, field, removed, userId });
  return {
    ok: true,
    text: `${
      field === "regexRules"
        ? `已删除第 ${current.indexOf(removed) + 1} 条${label}。`
        : field === "userWhitelist"
          ? `已删除${label}：${removed}`
          : `已删除${label}。`
    }\n\n${formatRules(ctx, groupId)}`,
  };
}
