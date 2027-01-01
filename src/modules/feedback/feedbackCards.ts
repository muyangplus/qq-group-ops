import { encodeCallback } from "../../bot/callbackData.js";
import {
  escapeCardText,
  quoteCardLines,
  renderCard,
} from "../../bot/cardTemplate.js";
import { viewButton, viewButtonWithOptions } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import {
  FEEDBACK_KIND_LABELS,
  FEEDBACK_STATUS_LABELS,
  type FeedbackTicket,
} from "./feedback.js";

export const FEEDBACK_NAMESPACE = "feedback";

/** 提交人的回执：交给了哪个群、谁看得到。 */
export function feedbackReceiptCard(
  ticket: FeedbackTicket,
  groupLabel: string,
): RichMessage {
  return renderCard({
    title: `${FEEDBACK_KIND_LABELS[ticket.kind]}已提交`,
    lines: [
      `**编号**：#${ticket.code}`,
      `**提交到**：${escapeCardText(groupLabel)}`,
      ...(ticket.targetQq === ""
        ? []
        : [`**被举报的 QQ号**：${ticket.targetQq}`]),
      "",
      "本群审核员可查看内容，但无法查看提交人；群管理员和全局超管可查看提交人。机器人不会因此自动处罚任何人。",
      ...(ticket.targetQq === ""
        ? []
        : [
            "被举报人如为审核员或管理员，无法查看该举报；但如其未绑定该 QQ号，机器人无法识别。",
          ]),
      "处理完成后会私信通知你。",
    ],
    rows: [[withdrawButton("withdraw", "撤回", ticket)]],
  });
}

/** 我提交过的。 */
export function feedbackListCard(
  tickets: readonly FeedbackTicket[],
  usage: string,
): RichMessage {
  return renderCard({
    title: "我的举报与意见",
    lines:
      tickets.length === 0
        ? ["暂无提交记录。", "", ...usage.split("\n")]
        : tickets.map(
            (ticket, index) =>
              `${index + 1}. ${FEEDBACK_KIND_LABELS[ticket.kind]} #${ticket.code} · ${formatDisplayTime(ticket.createdAt)} · ${ticket.status === "pending" ? "待处理" : "已处理"}`,
          ),
    rows: [
      tickets.flatMap((ticket, index) =>
        ticket.status === "pending"
          ? [withdrawButton(`withdraw-${index}`, `撤${index + 1}`, ticket)]
          : [],
      ),
    ],
  });
}

/** 推给审核员的提醒：内容点开再看，通知栏里不露出来。 */
export function feedbackNoticeCard(
  { code, kind }: FeedbackTicket,
  groupLabel: string,
): RichMessage {
  return renderCard({
    title: `有新的${FEEDBACK_KIND_LABELS[kind]}`,
    lines: [`**群**：${escapeCardText(groupLabel)}`, `**编号**：#${code}`],
    rows: [[viewButton("view", "查看", FEEDBACK_NAMESPACE, "view", code)]],
    footer: ["也可以在管理后台「举报与意见」中处理"],
  });
}

/** 审核员看一条。`submitter` 只在看的人是群管理员以上时传。 */
export function feedbackTicketCard(
  ticket: FeedbackTicket,
  view: {
    groupLabel: string;
    submitter?: string | undefined;
    notice?: string | undefined;
  },
): RichMessage {
  return renderCard({
    title: FEEDBACK_KIND_LABELS[ticket.kind],
    lines: [
      ...(view.notice === undefined
        ? []
        : [`**结果**：${escapeCardText(view.notice)}`]),
      `**编号**：#${ticket.code}`,
      `**群**：${escapeCardText(view.groupLabel)}`,
      `**状态**：${FEEDBACK_STATUS_LABELS[ticket.status]}`,
      `**时间**：${formatDisplayTime(ticket.createdAt)}`,
      ...(ticket.targetQq === ""
        ? []
        : [`**被举报的 QQ号**：${ticket.targetQq}（由提交人填写，未核实）`]),
      ...(view.submitter === undefined
        ? []
        : [`**提交人**：${escapeCardText(view.submitter)}`]),
      "",
      ...contentLines(ticket),
    ],
    ...(ticket.status === "pending"
      ? {
          rows: [
            [
              viewButton("done", "已处理", FEEDBACK_NAMESPACE, "done", ticket.code),
              viewButton(
                "dismiss",
                "不处理",
                FEEDBACK_NAMESPACE,
                "dismiss",
                ticket.code,
              ),
            ],
          ],
          footer: ["按钮仅标记结果并通知提交人，如需处罚请另行操作"],
        }
      : {}),
  });
}

export function feedbackHandledCard(
  { code, kind }: FeedbackTicket,
  groupLabel: string,
): RichMessage {
  return renderCard({
    title: `你的${FEEDBACK_KIND_LABELS[kind]}已处理`,
    lines: [
      `**编号**：#${code}`,
      `**群**：${escapeCardText(groupLabel)}`,
      "管理员已处理完毕，感谢你的反馈。",
    ],
  });
}

function contentLines({ content }: FeedbackTicket): string[] {
  return content === ""
    ? ["（内容已按要求删除）"]
    : quoteCardLines(content.split("\n").map((line) => escapeCardText(line, 600)).join("\n"));
}

function withdrawButton(id: string, label: string, { code }: FeedbackTicket) {
  return viewButtonWithOptions(
    id,
    label,
    encodeCallback(FEEDBACK_NAMESPACE, "withdraw", code),
    {
      modal: {
        content: `撤回 #${code} 后，审核员将无法查看该内容。`,
        confirmText: "撤回",
        cancelText: "取消",
      },
    },
  );
}
