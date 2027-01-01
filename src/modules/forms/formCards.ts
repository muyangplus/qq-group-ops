import { encodeCallback } from "../../bot/callbackData.js";
import {
  escapeCardText,
  renderCard,
  type CardButton,
} from "../../bot/cardTemplate.js";
import { viewButton, viewButtonWithOptions } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import {
  answerLines,
  renderQuestionCard,
} from "../activity/activityQuestionCards.js";
import {
  questionsVersion,
  type CollectedAnswers,
} from "../activity/activitySignupForm.js";
import type { CollectForm, FormSubmission } from "./form.js";

export const FORM_NAMESPACE = "form";

/** 发到群里的填写入口：题目不多说，点了在私信里一题一题问。 */
export function formCard(form: CollectForm): RichMessage {
  return renderCard({
    title: "信息收集",
    lines: [
      `**${escapeCardText(form.title)}**`,
      ...introLines(form),
      "",
      `共 ${form.questions.length} 道题，${deadline(form)}截止。点击「填写」后在私信中回答，群内不可见。`,
    ],
    rows: [
      [
        {
          ...viewButton("fill", "填写", FORM_NAMESPACE, "open", form.code),
          style: 1,
        },
      ],
    ],
    footer: [`也可以私信机器人：/form fill #${form.code}`],
  });
}

/** 问一道题；第一题带上「谁能看到、留多久」。 */
export function formQuestionCard(
  form: CollectForm,
  { answers }: CollectedAnswers,
  index: number,
  retentionDays: number,
  problem?: string,
): RichMessage {
  const version = questionsVersion(form.questions);
  const answerCommand = `/form answer #${form.code} ${index + 1} `;
  return renderQuestionCard({
    title: "填表",
    heading: [
      `**${escapeCardText(form.title)}**（#${form.code}）`,
      ...(index === 0
        ? [...introLines(form), privacyNotice(retentionDays)]
        : []),
    ],
    questions: form.questions,
    index,
    answers,
    problem,
    choiceButton: (id, label, choice) =>
      viewButton(
        id,
        label,
        FORM_NAMESPACE,
        "answer",
        form.code,
        version,
        index,
        choice,
      ),
    answerCommand,
    footer: [`回答全部题目后才会提交。也可发送：${answerCommand}<答案>`],
  });
}

/** 填写人自己看的回执。 */
export function submissionCard(
  form: CollectForm,
  submission: FormSubmission,
  { open, title }: { open: boolean; title: string },
): RichMessage {
  return renderCard({
    title,
    lines: [
      `**${escapeCardText(form.title)}**（#${form.code}）`,
      "",
      ...answerLines(submission.answers),
      "",
      open
        ? `${deadline(form)}前可重新填写。`
        : "已停止收集，无法修改，但可以撤回。",
    ],
    rows: [
      [
        ...(open
          ? [viewButton("again", "重新填写", FORM_NAMESPACE, "again", form.code)]
          : []),
        viewButtonWithOptions(
          "withdraw",
          "撤回",
          encodeCallback(FORM_NAMESPACE, "withdraw", form.code),
          {
            modal: {
              content: "撤回后，你填写的内容将从该收集表中删除。",
              confirmText: "撤回",
              cancelText: "取消",
            },
          },
        ),
      ],
    ],
  });
}

/** 群管理员看的一张表：只有份数，不显示谁填了什么。 */
export function formManageCard(
  form: CollectForm,
  { open, count, notice }: { open: boolean; count: number; notice?: string },
): RichMessage {
  return renderCard({
    title: "收集表",
    lines: [
      ...(notice === undefined ? [] : [`**结果**：${escapeCardText(notice)}`]),
      `**${escapeCardText(form.title)}**（#${form.code}）`,
      `**状态**：${status(form, open)}`,
      `**已收到**：${count} 份`,
      "",
      ...form.questions.map(
        ({ label, options, optional }, index) =>
          `${index + 1}. ${escapeCardText(label)}${optional ? "（选填）" : ""}` +
          (options.length > 0 ? `：${escapeCardText(options.join(" / "))}` : ""),
      ),
    ],
    ...(open
      ? {
          rows: [
            [
              viewButton("send", "发送到群", FORM_NAMESPACE, "send", form.code),
              stopButton(form),
            ],
          ],
        }
      : {}),
    footer: ["查看内容、导出、修改题目：管理后台「收集表」"],
  });
}

export function formListCard(
  forms: readonly { form: CollectForm; open: boolean; count: number }[],
  usage: string,
): RichMessage {
  return renderCard({
    title: "收集表",
    lines:
      forms.length === 0
        ? ["本群暂无收集表。", "", ...usage.split("\n")]
        : forms.map(
            ({ form, open, count }, index) =>
              `${index + 1}. **${escapeCardText(form.title)}**（#${form.code}）· ${status(form, open)} · ${count} 份`,
          ),
    rows: [
      forms.map(({ form }, index) =>
        viewButton(
          `show-${index}`,
          String(index + 1),
          FORM_NAMESPACE,
          "show",
          form.code,
        ),
      ),
      [viewButton("help", "帮助", "help", "topic", "form")],
    ],
  });
}

function introLines({ intro }: CollectForm): string[] {
  return intro === "" ? [] : intro.split("\n").map(escapeCardText);
}

function privacyNotice(retentionDays: number): string {
  return (
    "本群群管理员和全局超管可查看你填写的内容。" +
    (retentionDays > 0 ? `停止收集 ${retentionDays} 天后自动删除。` : "")
  );
}

function stopButton(form: CollectForm): CardButton {
  return viewButtonWithOptions(
    "stop",
    "停止收集",
    encodeCallback(FORM_NAMESPACE, "stop", form.code),
    {
      modal: {
        content: "停止后无法继续填写，已收到的内容会保留。",
        confirmText: "停止",
        cancelText: "取消",
      },
    },
  );
}

function status(form: CollectForm, open: boolean): string {
  return open ? `收集中，${deadline(form)}截止` : "已停止";
}

/** `12-23 18:00 `（展示时区）。 */
function deadline({ endsAt }: CollectForm): string {
  return `${formatDisplayTime(endsAt).slice("YYYY-".length, -":ss".length)} `;
}
