import { extractPageToken } from "../../bot/callbackData.js";
import {
  type CardButton,
  escapeCardText,
  quoteCardLines,
} from "../../bot/cardTemplate.js";
import {
  actionButton,
  cardFromText,
  type CardResult,
  viewButton,
} from "../../bot/commandKit.js";
import type { EffectiveGroupConfig } from "../rules/groupConfig.js";
import type { JoinContext } from "./context.js";
import type { JoinRequest } from "./joinAudit.js";
import { evaluateConfiguredJoinRules } from "./joinRules.js";
import { departureLine } from "./memberChanges.js";
import {
  canView,
  failureCard,
  helpButton,
  pendingPageButton,
} from "./reviewSupport.js";

/** 每条申请占一行按钮，键盘最多 5 行，所以每页 3 条。 */
const PAGE_SIZE = 3;

const TITLE = "待审批入群申请";

/** `/pending` 与翻页 / 刷新回调共用的待审批列表卡。 */
export function pendingCard(
  ctx: JoinContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
  notice?: string,
): CardResult {
  const { page, rest } = extractPageToken(parts);
  const targetGroupId = ctx.helpers.resolveTargetGroupId(groupId, rest[0]);
  if (!targetGroupId) {
    return failureCard(
      TITLE,
      [
        "该指令需要在群内使用，或在私信中提供群号 / #群短码。",
        "用法：/pending <群号|#群短码> [+页码]",
      ],
      [helpButton()],
    );
  }
  if (!canView(ctx, userId, targetGroupId)) {
    return failureCard(
      "权限不足",
      ["需要审核员或以上权限。"],
      [helpButton()],
    );
  }

  const groupLabel = ctx.helpers.displayGroup(targetGroupId);
  const pending = ctx.joinAudit.pending(targetGroupId);
  if (pending.length === 0) {
    return cardFromText(
      TITLE,
      [
        ...ctx.helpers.renderNotice(notice),
        `群 ${groupLabel}：当前没有待审批入群申请。`,
      ].join("\n"),
      {
        rows: [[pendingPageButton("refresh", "刷新", targetGroupId, 1)]],
        footer: [`本群：${groupLabel}`],
      },
    );
  }

  const pageCount = Math.ceil(pending.length / PAGE_SIZE);
  // 私信里翻页要带上群，否则会回到选群卡
  const command = groupId ? "/pending" : `/pending ${groupLabel}`;
  const current = Math.min(Math.max(page, 1), pageCount);
  const slice = pending.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const config = ctx.configStore.getAt(targetGroupId, new Date());
  const lines = [
    `**群**：${groupLabel}`,
    `**待审批**：共 ${pending.length} 条 · 第 ${current} / ${pageCount} 页`,
    ...ctx.helpers.renderNotice(notice),
    ...slice.flatMap((request) => requestLines(ctx, request, config)),
  ];
  return cardFromText(TITLE, lines.join("\n"), {
    rows: [
      ...slice.map((request) => requestButtons(ctx, request, current)),
      pagingButtons(targetGroupId, current, pageCount),
    ],
    footer: [
      ...(current < pageCount ? [`下一页：${command} +${current + 1}`] : []),
      ...(current > 1 ? [`上一页：${command} +${current - 1}`] : []),
    ],
  });
}

function requestLines(
  ctx: JoinContext,
  request: JoinRequest,
  config: EffectiveGroupConfig,
): string[] {
  const code = ctx.helpers.displayRequest(request.requestId);
  const applicant = ctx.helpers.displayUser(request.userId);
  const opinion = reviewOpinion(ctx, request, config);
  const left = ctx.memberChanges?.lastDeparture(
    request.groupId,
    request.userId,
  );
  return [
    "",
    `**${escapeCardText(code)}** · 申请人：${escapeCardText(applicant)}`,
    `理由：${escapeCardText(request.reason) || "（未填写）"}`,
    ...(left ? [departureLine(left)] : []),
    ...(opinion ? quoteCardLines(opinion) : []),
  ];
}

function reviewOpinion(
  ctx: JoinContext,
  request: JoinRequest,
  config: EffectiveGroupConfig,
): string | undefined {
  if (!config.joinReviewOpinion || !ctx.joinRules) {
    return undefined;
  }
  return evaluateConfiguredJoinRules(ctx.joinRules, config, request.reason)
    .opinion;
}

function requestButtons(
  ctx: JoinContext,
  request: JoinRequest,
  page: number,
): CardButton[] {
  const code = ctx.helpers.displayRequest(request.requestId);
  return [
    // 「通过」不需要参数，走回调并回一张刷新后的列表
    {
      ...viewButton(
        `approve-${code}`,
        "通过",
        "pending",
        "approve",
        request.groupId,
        request.requestId,
        page,
      ),
      style: 1,
    },
    // 「拒绝」按默认理由直接拒绝；「自定义理由」只把指令填进输入框。
    // 两者都走 `/reject`，权限与审计一致。
    actionButton(`reject-${code}`, "拒绝", `/reject ${code}`, {
      style: 3,
      modal: {
        content: "确认拒绝该入群申请？（可先补上原因）",
        confirmText: "拒绝",
        cancelText: "取消",
      },
    }),
    actionButton(`reject-custom-${code}`, "自定义理由", `/reject ${code} `, {
      style: 3,
      fillOnly: true,
    }),
  ];
}

function pagingButtons(
  groupId: string,
  current: number,
  pageCount: number,
): CardButton[] {
  return [
    ...(current > 1
      ? [pendingPageButton("prev", "上一页", groupId, current - 1)]
      : []),
    ...(current < pageCount
      ? [pendingPageButton("next", "下一页", groupId, current + 1)]
      : []),
    pendingPageButton("refresh", "刷新", groupId, current),
  ];
}
