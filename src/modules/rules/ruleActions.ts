import type { CardButton } from "../../bot/cardTemplate.js";
import {
  cardFromText,
  type CardResult,
  isGlobalTarget,
  viewButton,
} from "../../bot/commandKit.js";
import { getLogger } from "../../kernel/logger.js";
import type { RulesContext } from "./context.js";
import {
  DEFAULT_GROUP_ID,
  describePunishActions,
  PUNISH_ACTION_KEYS,
  PUNISH_ACTION_LABELS,
  type PunishActions,
} from "./groupConfigCore.js";
import {
  canManageRules,
  denyUnlessManager,
  ruleDeniedCard,
} from "./ruleAccess.js";
import { listFieldOf, listOverride, setRule } from "./ruleEdits.js";
import {
  isRosterField,
  normalizeRulePanel,
  type RosterMode,
  RULE_PANEL_FIELDS,
  type RuleField,
  ruleFieldLabel,
  ruleValueLabel,
} from "./ruleFields.js";
import { rulesCard } from "./ruleOverviewCards.js";
import { rulesPanelCard } from "./rulePanels.js";

/**
 * 规则按钮的执行动作：改完回到同一张子卡，结果写在卡片顶部。
 *
 * 按钮数据不可信，每个动作都自己重新校验权限（见 docs/CARD-STANDARD.md §5）。
 * `replyGroupId` 是点按钮所在的群（私信为空），只决定要不要在首行 @ 操作人。
 */

const log = getLogger("admin-commands");

/** 开关 / 枚举切换（`cb:rules:toggle:<群>:<字段>:<值>[:<子卡>:<页>:<模式>]`）。 */
export async function toggleRulesCard(
  ctx: RulesContext,
  targetGroupId: string,
  field: string,
  value: string,
  userId: string,
  panel?: string,
  replyGroupId?: string,
  page = 1,
  mode: RosterMode = "allow",
): Promise<CardResult> {
  // 回调里本来就带着群 id，**不要**再按「私信指令」口径去反查 `#短码/绑定群号`：
  // 群没绑定过时反查会失败，于是点了开关却报「需要提供已绑定的群号」（真机现象）。
  const result = setRule(ctx, userId, {
    groupId: isGlobalTarget(targetGroupId) ? DEFAULT_GROUP_ID : targetGroupId,
    field,
    value,
  });
  const render = (outcome: string): CardResult => {
    const notice = `${ctx.helpers.mention(replyGroupId, userId)}${outcome}`;
    return panel
      ? rulesPanelCard(ctx, panel, targetGroupId, userId, notice, page, mode)
      : rulesCard(ctx, undefined, userId, ["rules", targetGroupId], notice);
  };

  if (!result.ok) {
    log.warn("rule update via callback failed", {
      targetGroupId,
      field,
      value,
      userId,
      reason: result.text,
    });
    // 失败也回**同一张菜单**：原因写在菜单顶部，当前状态一眼可见；
    // `ok: false` 保留下来，调用方仍能识别这次没有改动
    return { ...render(`未修改：${result.text.split("\n")[0]}`), ok: false };
  }
  log.info("rule updated via callback", { targetGroupId, field, value, userId });
  return render(
    `已更新：${ruleFieldLabel(field)} → ${ruleValueLabel(field, value)}`,
  );
}

/** 违规处理动作开关（`cb:rules:punishToggle:<群>:<动作>`）：五个动作互相独立，一次翻转一个。 */
export function punishToggleCard(
  ctx: RulesContext,
  targetGroupId: string,
  rawKey: string,
  userId: string,
  replyGroupId?: string,
): CardResult {
  const denied = denyUnlessManager(ctx, userId, targetGroupId, "修改规则");
  if (denied) {
    return denied;
  }
  const key = PUNISH_ACTION_KEYS.find((item) => item === rawKey);
  if (!key) {
    return ruleDeniedCard(targetGroupId, "未知的违规处理动作。");
  }
  const { punishActions } = ctx.configStore.get(targetGroupId);
  const next: PunishActions = { ...punishActions, [key]: !punishActions[key] };
  ctx.configStore.setOverride(
    { groupId: targetGroupId, punishActions: next },
    { actorId: userId },
  );
  log.info("punish action toggled via callback", {
    targetGroupId,
    key,
    enabled: next[key],
    userId,
  });
  return rulesPanelCard(
    ctx,
    "punish",
    targetGroupId,
    userId,
    `${ctx.helpers.mention(replyGroupId, userId)}` +
      `已把「${PUNISH_ACTION_LABELS[key]}」设为${next[key] ? "开" : "关"}；` +
      `当前动作：${describePunishActions(next)}`,
  );
}

/** 学院 / 年级点选（`cb:rules:rosterToggle:<群>:<字段>:<模式>:<取值>`）：有则删、无则加。 */
export function rosterToggleCard(
  ctx: RulesContext,
  targetGroupId: string,
  field: string,
  mode: RosterMode,
  option: string,
  userId: string,
  replyGroupId?: string,
  page = 1,
): CardResult {
  const denied = denyUnlessManager(ctx, userId, targetGroupId, "修改名单");
  if (denied) {
    return denied;
  }
  if (!isRosterField(field)) {
    return ruleDeniedCard(targetGroupId, "未知的名单字段。");
  }
  const value = option.trim();
  if (value.length === 0) {
    return ruleDeniedCard(targetGroupId, "没有识别到要切换的取值。");
  }
  const current = ctx.configStore.get(targetGroupId)[field];
  const selected = !current.includes(value);
  ctx.configStore.setOverride(
    listOverride(
      targetGroupId,
      field,
      selected
        ? [...current, value].sort()
        : current.filter((item) => item !== value),
    ),
    { actorId: userId },
  );
  log.info("rule roster toggled via callback", {
    targetGroupId,
    field,
    option: value,
    userId,
  });
  return rulesPanelCard(
    ctx,
    "roster",
    targetGroupId,
    userId,
    `${ctx.helpers.mention(replyGroupId, userId)}${selected ? "已选中" : "已取消"}：${value}`,
    page,
    mode,
  );
}

/**
 * 关键词逐条删除（`cb:rules:delKeyword:<群>:<序号>:<页码>`）。
 *
 * 序号是整份词表里的下标（从 0 开始）；删除后回到同一页，页尾自动收敛到上一页。
 */
export function delKeywordCard(
  ctx: RulesContext,
  targetGroupId: string,
  serial: number,
  page: number,
  userId: string,
  replyGroupId?: string,
): CardResult {
  const denied = denyUnlessManager(ctx, userId, targetGroupId, "删除关键词");
  if (denied) {
    return denied;
  }
  const keywords = [...ctx.configStore.get(targetGroupId).keywords];
  if (!Number.isInteger(serial) || serial < 0 || serial >= keywords.length) {
    return ruleDeniedCard(
      targetGroupId,
      "该关键词已不存在，可能已被其它操作删除。",
    );
  }
  const removed = keywords[serial];
  keywords.splice(serial, 1);
  ctx.configStore.setOverride({ groupId: targetGroupId, keywords }, { actorId: userId });
  log.info("rule keyword deleted via callback", {
    targetGroupId,
    removed,
    userId,
  });
  return rulesPanelCard(
    ctx,
    "keyword",
    targetGroupId,
    userId,
    `${ctx.helpers.mention(replyGroupId, userId)}已删除第 ${serial + 1} 条关键词。`,
    page,
  );
}

/** 清空关键词（`cb:rules:clearKeyword:<群>`）：写成「显式的空列表」，不是恢复继承。 */
export function clearKeywordsCard(
  ctx: RulesContext,
  targetGroupId: string,
  userId: string,
  replyGroupId?: string,
): CardResult {
  const denied = denyUnlessManager(ctx, userId, targetGroupId, "清空关键词");
  if (denied) {
    return denied;
  }
  ctx.configStore.setOverride({ groupId: targetGroupId, keywords: [] }, { actorId: userId });
  log.info("rule keywords cleared via callback", { targetGroupId, userId });
  return rulesPanelCard(
    ctx,
    "keyword",
    targetGroupId,
    userId,
    `${ctx.helpers.mention(replyGroupId, userId)}已清空关键词。`,
  );
}

/** 清空正则 / 白名单（`cb:rules:clearList:<群>:<字段>`）。 */
export function clearRuleListCard(
  ctx: RulesContext,
  targetGroupId: string,
  rawField: string,
  userId: string,
  replyGroupId?: string,
): CardResult {
  if (!canManageRules(ctx, userId, targetGroupId)) {
    return {
      ...cardFromText("群规则", "权限不足：需要群管理员或以上权限。"),
      ok: false,
    };
  }
  const field = listFieldOf(rawField);
  if (!field) {
    return cardFromText("群规则", "未知字段。");
  }
  ctx.configStore.setOverride(listOverride(targetGroupId, field, []), { actorId: userId });
  log.info("rule list cleared via callback", { targetGroupId, field, userId });
  return rulesPanelCard(
    ctx,
    "regex",
    targetGroupId,
    userId,
    `${ctx.helpers.mention(replyGroupId, userId)}已清空${ruleFieldLabel(field)}。`,
  );
}

/**
 * 恢复本页继承（`cb:rules:resetPage:<群>:<子卡>:<字段列表>`）。
 *
 * 字段列表由按钮带过来，但仍按子卡白名单过滤，避免伪造按钮清掉别的字段。
 */
export function resetRulePageCard(
  ctx: RulesContext,
  targetGroupId: string,
  panel: string,
  rawFields: string,
  userId: string,
  replyGroupId?: string,
  page = 1,
  mode: RosterMode = "allow",
): CardResult {
  const denied = denyUnlessManager(ctx, userId, targetGroupId, "恢复继承");
  if (denied) {
    return denied;
  }
  const panelId = normalizeRulePanel(panel);
  const allowed: readonly string[] = RULE_PANEL_FIELDS[panelId];
  // 字段多的子卡只写 all，免得按钮数据太长
  const fields = (rawFields === "all" ? allowed.join(",") : rawFields)
    .split(",")
    .map((field) => field.trim())
    .filter((field): field is RuleField => allowed.includes(field));
  if (fields.length === 0) {
    return ruleDeniedCard(targetGroupId, "本页没有可恢复的字段。");
  }
  ctx.configStore.clearFields(targetGroupId, fields, { actorId: userId });
  log.info("rule page reset", { targetGroupId, panel: panelId, fields, userId });
  return rulesPanelCard(
    ctx,
    panelId,
    targetGroupId,
    userId,
    `${ctx.helpers.mention(replyGroupId, userId)}已恢复本页继承：${fields
      .map(ruleFieldLabel)
      .join("、")}`,
    page,
    mode,
  );
}

/** 恢复全部继承（`cb:rules:resetAll:<群>`）：清空该群的全部字段级覆盖。 */
export function resetAllRulesCard(
  ctx: RulesContext,
  targetGroupId: string,
  userId: string,
  replyGroupId?: string,
): CardResult {
  const denied = denyUnlessManager(ctx, userId, targetGroupId, "恢复继承");
  if (denied) {
    return denied;
  }
  ctx.configStore.removeOverride(targetGroupId, { actorId: userId });
  log.info("rule overrides reset", { targetGroupId, userId });
  return rulesCard(
    ctx,
    undefined,
    userId,
    ["rules", targetGroupId],
    `${ctx.helpers.mention(replyGroupId, userId)}已恢复全部继承。`,
  );
}

/** 看词表（`cb:rules:keywords:<群>:<页码>`）。 */
export function keywordListCard(
  ctx: RulesContext,
  targetGroupId: string,
  userId: string,
  page = 1,
  replyGroupId?: string,
): Promise<CardResult> {
  return sendRuleListPrivately(ctx, targetGroupId, userId, replyGroupId, {
    items: ctx.configStore.get(targetGroupId).keywords,
    noun: "关键词",
    listName: "词表",
    cardTitle: "关键词词表",
    back: viewButton(
      "back",
      "返回关键词",
      "rules",
      "panelPage",
      targetGroupId,
      "keyword",
      page,
    ),
  });
}

/** 看正则（`cb:rules:regexes:<群>`）；编号可直接用于 `/rules del regex <序号>`。 */
export function regexListCard(
  ctx: RulesContext,
  targetGroupId: string,
  userId: string,
  replyGroupId?: string,
): Promise<CardResult> {
  return sendRuleListPrivately(ctx, targetGroupId, userId, replyGroupId, {
    items: ctx.configStore.get(targetGroupId).regexRules,
    noun: "正则规则",
    listName: "正则列表",
    cardTitle: "正则列表",
    back: viewButton("back", "返回正则", "rules", "panel", targetGroupId, "regex"),
  });
}

/**
 * 把整份审核词表**私信**发给操作人。
 *
 * 不在群里列出来是因为真机踩过：明文列出违规词会被平台判 `400 消息内容违规`，
 * 整条卡片发不出去；而且词表本来也不该摊给全群看。
 */
async function sendRuleListPrivately(
  ctx: RulesContext,
  targetGroupId: string,
  userId: string,
  replyGroupId: string | undefined,
  list: {
    items: readonly string[];
    noun: string;
    listName: string;
    cardTitle: string;
    back: CardButton;
  },
): Promise<CardResult> {
  const { items, noun, listName, cardTitle, back } = list;
  const denied = denyUnlessManager(ctx, userId, targetGroupId, `查看${listName}`);
  if (denied) {
    return denied;
  }
  const mention = ctx.helpers.mention(replyGroupId, userId);
  const reply = (outcome: string, ...hints: string[]): CardResult =>
    cardFromText(
      cardTitle,
      [...ctx.helpers.renderNotice(`${mention}${outcome}`), ...hints].join("\n"),
      { rows: [[back]] },
    );

  if (items.length === 0) {
    return reply(`本群还没有${noun}。`);
  }
  log.info("rule list sent privately", {
    targetGroupId,
    userId,
    list: cardTitle,
    count: items.length,
  });
  const card = cardFromText(
    `${cardTitle}（仅私信）`,
    [
      `群：${ctx.helpers.displayGroup(targetGroupId)} · 共 ${items.length} 条`,
      "",
      ...items.map((item, index) => `${index + 1}. ${item}`),
    ].join("\n"),
    { footer: [`${listName}只在私信里展示；群内卡片不列内容，避免触发平台内容审核。`] },
  );
  const sent = ctx.richMessages
    ? await ctx.richMessages.sendToUser(userId, card.rich)
    : { ok: false, detail: "未装配私信发送通道" };
  return sent.ok
    ? reply(`已私信发送${listName}（共 ${items.length} 条），请查看私聊。`)
    : {
        ...reply(
          `私信发送失败：${sent.detail}`,
          "请先在私聊里给机器人发一条消息（打开会话窗口）后再点一次。",
        ),
        ok: false,
      };
}
