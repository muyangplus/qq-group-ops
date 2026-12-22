import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import { viewButton } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type { AppealRecord } from "./appealRepository.js";
import {
  customMuteFooter,
  describePunishmentActions,
  excerptLines,
  punishButton,
  punishmentRows,
  STYLE_DANGER,
  STYLE_PRIMARY,
} from "./cardParts.js";
import type { PunishmentActions } from "./punishmentRepository.js";

/** 申诉的私信卡片（§B8）：给审核员的通知与同步、给申诉人的引导、回执与结果。 */

/** 申诉通知卡（推送给审核员；卡片上可直接调整处罚）。 */
export function buildAppealNoticeCard(input: {
  groupLabel: string;
  userLabel: string;
  recordId: string;
  appealId: string;
  reason: string;
  messageExcerpt: string;
  actions: PunishmentActions;
  createdAt: Date;
  withButtons: boolean;
  canBlacklistGlobal: boolean;
}): RichMessage {
  return renderCard({
    title: "申诉通知",
    lines: [
      ...excerptLines(input.messageExcerpt),
      `**群**：${escapeCardText(input.groupLabel)}`,
      `**申诉人**：${escapeCardText(input.userLabel)}`,
      `**处罚记录**：#${input.recordId}（申诉 #${input.appealId}）`,
      `**原处罚**：${describePunishmentActions(input.actions)}`,
      `**申诉理由**：${escapeCardText(input.reason) || "（未填写）"}`,
      "",
      `**时间**：${formatDisplayTime(input.createdAt)}`,
    ],
    ...(input.withButtons
      ? {
          rows: [
            [
              {
                ...viewButton(
                  "accept",
                  "通过申诉",
                  "appeal",
                  "accept",
                  input.appealId,
                ),
                style: STYLE_PRIMARY,
              },
              {
                ...viewButton(
                  "reject",
                  "驳回申诉",
                  "appeal",
                  "reject",
                  input.appealId,
                ),
                style: STYLE_DANGER,
              },
            ],
            ...punishmentRows(input),
          ],
        }
      : {}),
    footer: customMuteFooter(input.recordId),
  });
}

/** 申诉回执卡（发给申诉人本人）。 */
export function buildAppealReceiptCard(input: {
  recordId: string;
  reason: string;
  groupLabel: string;
  messageExcerpt: string;
  updated: boolean;
  withButtons: boolean;
}): RichMessage {
  const record = `#${input.recordId}`;
  return renderCard({
    title: input.updated ? "申诉已更新" : "申诉已提交",
    lines: [
      ...excerptLines(input.messageExcerpt),
      `**处罚记录**：${record}`,
      `**群**：${escapeCardText(input.groupLabel)}`,
      `**申诉理由**：${escapeCardText(input.reason) || "（未填写）"}`,
      "",
      "已私信给该群的审核员及以上成员，处理结果会再私信通知你。",
    ],
    ...(input.withButtons
      ? {
          rows: [
            [
              {
                id: "appeal-again",
                label: "补充理由",
                command: `/appeal ${record} `,
                fillOnly: true,
                unsupportTips: `请直接发送 /appeal ${record} <理由>`,
              },
            ],
          ],
        }
      : {}),
  });
}

/**
 * 申诉引导卡（点群内「我要申诉」按钮后私信给当事人）。
 *
 * 当事人**正在禁言**时，QQ 客户端会拦住指令按钮的发送，所以主按钮「直接提交」必须是回调
 * （一键提交**无理由**申诉）；「写理由提交」把指令填进输入框，能发出去时才带理由。
 */
export function buildAppealGuideCard(input: {
  recordId: string;
  groupLabel: string;
  messageExcerpt: string;
  withButtons: boolean;
}): RichMessage {
  const record = `#${input.recordId}`;
  return renderCard({
    title: "我要申诉",
    lines: [
      ...excerptLines(input.messageExcerpt),
      `**处罚记录**：${record}`,
      `**群**：${escapeCardText(input.groupLabel)}`,
      // 没有按钮时（老客户端 / 键盘被平台拒绝）必须给出可复制的等价指令
      ...(input.withButtons
        ? []
        : [
            "",
            "私聊机器人发送下面这条即可提交（可以补一句理由）：",
            `/appeal ${record} <理由>`,
          ]),
    ],
    ...(input.withButtons
      ? {
          rows: [
            [
              {
                ...viewButton(
                  "appeal-submit",
                  "直接提交",
                  "appeal",
                  "submit",
                  input.recordId,
                ),
                style: STYLE_PRIMARY,
              },
              {
                id: "appeal",
                label: "写理由提交",
                command: `/appeal ${record} `,
                fillOnly: true,
                unsupportTips: `请直接发送 /appeal ${record} <理由>`,
              },
            ],
          ],
        }
      : {}),
  });
}

/** 申诉处理结果卡（私信给**申诉人本人**）。 */
export function buildAppealDecisionCard(input: {
  appealId: string;
  recordId: string;
  groupLabel: string;
  approved: boolean;
  reviewerLabel: string;
  note: string;
  createdAt: Date;
}): RichMessage {
  return renderCard({
    title: input.approved ? "申诉已通过" : "申诉已驳回",
    lines: [
      `**申诉**：#${input.appealId}`,
      `**处罚记录**：#${input.recordId}`,
      `**群**：${escapeCardText(input.groupLabel)}`,
      `**结果**：${outcomeText(input.approved)}`,
      `**处理人**：${escapeCardText(input.reviewerLabel)}`,
      ...(input.note.trim().length > 0
        ? [`**处理备注**：${escapeCardText(input.note)}`]
        : []),
      "",
      `**时间**：${formatDisplayTime(input.createdAt)}`,
    ],
  });
}

/** 处理结果同步卡（私信给其他审核员）：只同步状态，不带按钮，避免重复处理。 */
export function buildAppealHandledNoticeCard(input: {
  appealId: string;
  recordId: string;
  groupLabel: string;
  appellantLabel: string;
  approved: boolean;
  reviewerLabel: string;
}): RichMessage {
  return renderCard({
    title: "申诉已处理",
    lines: [
      `**申诉**：#${input.appealId}（处罚 #${input.recordId}）`,
      `**群**：${escapeCardText(input.groupLabel)}`,
      `**申诉人**：${escapeCardText(input.appellantLabel)}`,
      `**结果**：${outcomeText(input.approved)} · 由 ${escapeCardText(input.reviewerLabel)} 处理`,
    ],
  });
}

function outcomeText(approved: boolean): string {
  return approved ? "已通过（处罚已解除）" : "已驳回（处罚保持不变）";
}

/** 已有待处理申诉时给当事人的提示卡：处理完之前不接受重复提交，避免骚扰审核员。 */
export function buildDuplicateAppealCard(pending: AppealRecord): RichMessage {
  return renderCard({
    title: "已有待处理申诉",
    lines: [
      `**申诉**：#${pending.appealId}`,
      `**处罚记录**：#${pending.punishmentId}`,
      `**已提交理由**：${pending.reason.length > 0 ? escapeCardText(pending.reason) : "（未填写）"}`,
      "",
      "审核员还没处理，处理结果会私信通知你；在那之前不能重复提交或补充理由。",
    ],
  });
}

/** 私信发不出去时回在**群里**的提示：不含申诉内容。 */
export function buildReasonlessAppealGroupCard(userId: string): RichMessage {
  return renderCard({
    title: "申诉已提交",
    lines: [
      `<@!${userId}>`,
      "私信暂时发不出去，已按**无理由**提交申诉，审核员会处理。",
    ],
  });
}

/** 审核员点「驳回申诉」后的结果卡。 */
export function buildAppealRejectedCard(
  appeal: AppealRecord,
  reviewerLabel: string,
): RichMessage {
  return renderCard({
    title: "申诉已驳回",
    lines: [
      `**申诉**：#${appeal.appealId}`,
      `**处罚记录**：#${appeal.punishmentId}`,
      `**处理人**：${reviewerLabel}`,
    ],
  });
}

/** 审核员点「通过申诉」但处罚没解除成功：申诉仍待处理，可以重试。 */
export function buildAppealReleaseFailedCard(
  appeal: AppealRecord,
  reason: string,
): RichMessage {
  return renderCard({
    title: "申诉未处理",
    lines: [
      `**申诉**：#${appeal.appealId}（仍待处理）`,
      `**处罚记录**：#${appeal.punishmentId}`,
      reason,
    ],
    rows: [
      [
        viewButton("accept", "重试通过", "appeal", "accept", appeal.appealId),
        punishButton("view", "查看处罚", "view", [appeal.punishmentId]),
      ],
    ],
  });
}

/** 审核员点「通过申诉」后的结果卡。 */
export function buildAppealAcceptedCard(
  appeal: AppealRecord,
  releaseText: string | undefined,
): RichMessage {
  return renderCard({
    title: "申诉已通过",
    lines: [
      `**申诉**：#${appeal.appealId}`,
      `**处罚记录**：#${appeal.punishmentId}`,
      ...(releaseText !== undefined ? [releaseText] : []),
    ],
    rows: [[punishButton("view", "查看处罚", "view", [appeal.punishmentId])]],
    footer: ["已按处罚记录逐项撤销（撤回与踢出无法恢复）。"],
  });
}
