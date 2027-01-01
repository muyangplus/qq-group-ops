import type { CardButton } from "../../bot/cardTemplate.js";
import {
  cardFromText,
  type CardResult,
  isGlobalTarget,
  viewButton,
} from "../../bot/commandKit.js";
import { encodeCallback } from "../../bot/callbackData.js";
import { formatDuration } from "../../kernel/duration.js";
import type { RulesContext } from "./context.js";
import { DEFAULT_GROUP_ID } from "./groupConfigCore.js";
import {
  canManageGlobalRules,
  canManageRules,
  canViewRules,
  globalRulesDeniedCard,
  refusalCard,
} from "./ruleAccess.js";
import {
  ruleClearButton,
  rulePagingButtons,
  rulePanelButton,
  rulesHelpButton,
} from "./ruleButtons.js";
import { ruleFieldLabel, ruleFieldShortLabel } from "./ruleFields.js";
import { groupFooter, paginate } from "./rulePanelKit.js";
import { describeActiveSchedule, describeSchedules } from "./ruleScheduleText.js";
import { formatEffectiveConfig, keywordSummary } from "./ruleUsage.js";

/** 概览类卡片：本群规则、全局默认规则、覆盖率总览。 */

const OVERRIDES_PAGE_SIZE = 5;

const onOff = (value: boolean): string => (value ? "开" : "关");

export function formatRules(ctx: RulesContext, targetGroupId: string): string {
  return [
    formatEffectiveConfig(
      ctx.configStore.get(targetGroupId),
      `群 ${ctx.helpers.displayGroup(targetGroupId)} 规则配置：`,
    ),
    ...scheduleLines(ctx, targetGroupId),
  ].join("\n");
}

export function formatGlobalRules(ctx: RulesContext): string {
  return [
    formatEffectiveConfig(
      ctx.configStore.default,
      "全局默认规则（未单独配置的群继承）：",
    ),
    ...scheduleLines(ctx, DEFAULT_GROUP_ID),
  ].join("\n");
}

/** 设了时段才写：上面列的是平时的规则，这里说明现在是不是换了一套。 */
function scheduleLines(ctx: RulesContext, groupId: string): string[] {
  const { schedules } = ctx.configStore.get(groupId);
  return schedules.length > 0
    ? [
        `时段规则：${describeSchedules(schedules)}`,
        `当前：${describeActiveSchedule(ctx.configStore.activeSchedule(groupId, new Date()))}`,
      ]
    : [];
}

/**
 * `/rules [群号|#群短码]`：规则概览卡（§C）。
 *
 * 正文标明**本群覆盖了哪些字段**（其余继承全局），按钮是各子卡入口；
 * 审核员只能看，群管理员起才有修改入口。
 */
export function rulesCard(
  ctx: RulesContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
  notice?: string,
): CardResult {
  const target = parts[1];
  // 「选择群」只在私信里有意义：群里 `/rules` 就是本群
  const inPrivate = groupId === undefined;
  if (isGlobalTarget(target)) {
    return globalRulesCard(ctx, userId, inPrivate);
  }
  const targetGroupId = ctx.helpers.resolveTargetGroupId(groupId, target);
  if (!targetGroupId) {
    // 超管私信裸发 `/rules`：没有「本群」可言，直接给全局规则
    if (!target && canManageGlobalRules(ctx, userId)) {
      return globalRulesCard(ctx, userId, inPrivate);
    }
    return refusalCard("群规则", [
      "该指令需要在群内使用，或在私信中提供群号 / #群短码。",
      "用法：/rules <群号|#群短码>；全局默认规则：/rules all",
    ]);
  }
  if (!canViewRules(ctx, userId, targetGroupId)) {
    return refusalCard("权限不足", [
      "需要审核员或以上权限（查看）／群管理员或以上（修改）。",
    ]);
  }
  return cardFromText(
    "群规则",
    [
      ...ctx.helpers.renderNotice(notice),
      ...overviewLines(ctx, targetGroupId),
    ].join("\n"),
    {
      rows: overviewRows(ctx, userId, targetGroupId),
      footer: [
        groupFooter(ctx, targetGroupId),
        "「恢复本页继承」仅清除本页字段；「恢复全部继承」清空本群全部覆盖。",
      ],
    },
  );
}

function overviewLines(ctx: RulesContext, groupId: string): string[] {
  const config = ctx.configStore.get(groupId);
  const overridden = [...ctx.configStore.overriddenFields(groupId)].map(
    ruleFieldLabel,
  );
  return [
    overridden.length > 0
      ? `**本群覆盖**：${overridden.join("、")}（其余继承全局）`
      : "**本群覆盖**：全部继承全局",
    "",
    `**关键词**：${keywordSummary(config.keywords)}`,
    `**警告文案**：${config.warningMessage}`,
    `**禁言时长**：${formatDuration(config.muteDurationSeconds)}`,
    `**入群要求**：班级 ${onOff(config.joinRequireClass)} · 姓名 ${onOff(config.joinRequireName)} · 审核意见 ${onOff(config.joinReviewOpinion)}`,
    `**名单筛选**：学院 ${config.allowColleges.length}/${config.denyColleges.length} · 年级 ${config.allowYears.length}/${config.denyYears.length}`,
    `**机器人启用**：${onOff(config.enabled)} · 导出 ${onOff(config.exportEnabled)}`,
    ...scheduleLines(ctx, groupId),
  ];
}

/** 一行按钮文字总长 ≤12 字（见 docs/CARD-STANDARD.md）：4+4+4 刚好，再加一个字就超。 */
function overviewRows(
  ctx: RulesContext,
  userId: string,
  groupId: string,
): CardButton[][] {
  const manageRows: CardButton[][] = [
    [
      rulePanelButton(groupId, "toggle", "开关设置"),
      rulePanelButton(groupId, "decision", "入群审核"),
      rulePanelButton(groupId, "punish", "违规处理"),
    ],
    [
      rulePanelButton(groupId, "keyword", "关键词", "panel-keywords"),
      rulePanelButton(groupId, "roster", "名单筛选"),
      rulePanelButton(groupId, "guard", "刷屏广告"),
    ],
    [
      rulePanelButton(groupId, "more", "更多设置"),
      ruleClearButton(
        "resetAll",
        "恢复全部继承",
        "本群全部规则",
        encodeCallback("rules", "resetAll", groupId, "1"),
      ),
    ],
  ];
  return [
    ...(canManageRules(ctx, userId, groupId) ? manageRows : []),
    [
      ...(canManageGlobalRules(ctx, userId)
        ? [viewButton("global", "全局规则", "rules", "all")]
        : []),
      rulesHelpButton(),
    ],
  ];
}

/**
 * `/rules all`：全局默认规则卡（仅平台超管）。
 *
 * 与群规则**同一套子卡**，目标是 `DEFAULT_GROUP_ID`；只影响未单独覆盖该字段的群。
 */
function globalRulesCard(
  ctx: RulesContext,
  userId: string,
  withGroupPicker: boolean,
): CardResult {
  if (!canManageGlobalRules(ctx, userId)) {
    return globalRulesDeniedCard();
  }
  return cardFromText("全局规则（默认）", formatGlobalRules(ctx), {
    rows: [
      [
        rulePanelButton(DEFAULT_GROUP_ID, "toggle", "开关设置"),
        rulePanelButton(DEFAULT_GROUP_ID, "decision", "入群审核"),
        rulePanelButton(DEFAULT_GROUP_ID, "punish", "违规处理"),
      ],
      [
        rulePanelButton(DEFAULT_GROUP_ID, "keyword", "关键词", "panel-keywords"),
        rulePanelButton(DEFAULT_GROUP_ID, "roster", "名单筛选"),
        rulePanelButton(DEFAULT_GROUP_ID, "more", "更多设置"),
      ],
      [
        viewButton("overrides", "覆盖率总览", "rules", "overrides", "1"),
        viewButton("refresh", "刷新", "rules", "all"),
        rulesHelpButton(),
      ],
      [
        rulePanelButton(DEFAULT_GROUP_ID, "guard", "刷屏广告"),
        ...(withGroupPicker
          ? [viewButton("pick-group", "选择群", "cmd", "run", "/rules list")]
          : []),
      ],
    ],
    footer: [
      "仅影响未单独覆盖该字段的群；单个群可用「恢复本页继承」恢复为此处的设置。",
      "手动输入：/rules set all <字段> <值>",
    ],
  });
}

/** 全局规则覆盖率总览（`cb:rules:overrides:<页>`）：每页 5 个群，列出各群显式覆盖的字段。 */
export function ruleOverridesCard(
  ctx: RulesContext,
  userId: string,
  requestedPage = 1,
): CardResult {
  if (!canManageGlobalRules(ctx, userId)) {
    return globalRulesDeniedCard();
  }
  const summaries = ctx.configStore.listOverrideSummaries();
  const paged = paginate(summaries, requestedPage, OVERRIDES_PAGE_SIZE);
  const { items, page, pageCount } = paged;
  const lines = items.map(({ groupId, fields }) => {
    const names = fields.map(ruleFieldShortLabel).join("、");
    return `**${ctx.helpers.displayGroup(groupId)}**：${fields.length} 个字段（${names}）`;
  });
  const paging = rulePagingButtons(paged, "overrides", (target) => [target]);
  return cardFromText(
    "规则覆盖率总览",
    [
      "全局默认规则仅影响**未覆盖**的群；下面是各群的字段级覆盖情况。",
      `共 ${summaries.length} 个群有覆盖 · 第 ${page} / ${pageCount} 页`,
      "",
      ...(lines.length > 0
        ? lines
        : ["目前没有任何群覆盖全局规则（全部继承全局）。"]),
    ].join("\n"),
    {
      rows: [
        paging.length > 0
          ? paging
          : [viewButton("overrides", "刷新总览", "rules", "overrides", page)],
        [
          viewButton("back-global", "返回全局规则", "rules", "all"),
          rulesHelpButton(),
        ],
      ],
      footer: ["全局：全局默认规则（未单独配置的群继承）："],
    },
  );
}
