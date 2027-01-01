/** 定时发言内容的归一化、校验与改动描述（纯函数；写入前唯一入口）。 */

import {
  ANNOUNCEMENT_QUOTE_MAX,
  ANNOUNCEMENT_TEXT_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  DEFAULT_ANNOUNCEMENT_TITLE,
  MAX_ANNOUNCEMENT_BUTTONS,
  type AnnouncementButton,
  type AnnouncementContent,
  type AnnouncementContentInput,
  type ScheduledAnnouncement,
} from "./announcementModel.js";

/** 手写官方标签会绕过总开关和每天 1 次的限制。 */
const EVERYONE_TAG_PATTERN = /<\s*qqbot-at-everyone/iu;

/** 按钮文字上限（卡片标准硬约束）。 */
const BUTTON_LABEL_MAX = 10;

export type ContentNormalizeResult =
  | { ok: true; content: AnnouncementContent }
  | { ok: false; error: string };

/** 归一化 + 校验一条定时发言的内容。 */
export function normalizeAnnouncementContent(
  input: AnnouncementContentInput,
): ContentNormalizeResult {
  const mode = input.mode ?? "text";
  const text = (input.text ?? "").trim();
  const title = (input.title ?? "").trim() || DEFAULT_ANNOUNCEMENT_TITLE;
  const quote = (input.quote ?? "").trim();
  const buttons = (input.buttons ?? []).map(normalizeButton);
  const reference = input.reference === true;

  const error =
    modeError(mode) ??
    (text.length === 0 ? "正文不能为空" : undefined) ??
    lengthError("正文", text, ANNOUNCEMENT_TEXT_MAX) ??
    lengthError("卡片标题", title, ANNOUNCEMENT_TITLE_MAX) ??
    lengthError("引用块", quote, ANNOUNCEMENT_QUOTE_MAX) ??
    buttonsError(buttons) ??
    ([title, text, quote].some((part) => EVERYONE_TAG_PATTERN.test(part))
      ? "正文中不能直接填写 @全体 的代码，请开启「@全体成员」"
      : undefined);
  if (error !== undefined) {
    return { ok: false, error };
  }
  if (mode === "text" && (quote.length > 0 || buttons.length > 0 || reference)) {
    return {
      ok: false,
      error: "引用块 / 按钮 / 引用回复仅可用于卡片形式（请将形式改为 card）",
    };
  }
  return {
    ok: true,
    content: {
      mode,
      title,
      text,
      ...(quote.length > 0 ? { quote } : {}),
      buttons,
      ...(input.image ? { image: input.image } : {}),
      mentionAll: input.mentionAll === true,
      reference,
    },
  };
}

/** 局部更新：没传的字段沿用当前内容，合并后重新走一遍完整校验。 */
export function mergeAnnouncementContent(
  current: AnnouncementContent,
  patch: AnnouncementContentInput,
): ContentNormalizeResult {
  return normalizeAnnouncementContent({
    mode: patch.mode ?? current.mode,
    title: patch.title ?? current.title,
    text: patch.text ?? current.text,
    quote: patch.quote ?? current.quote,
    buttons: patch.buttons ?? current.buttons,
    reference: patch.reference ?? current.reference,
    mentionAll: patch.mentionAll ?? current.mentionAll,
    image: patch.image === undefined ? current.image : patch.image,
  });
}

function normalizeButton(button: AnnouncementButton): AnnouncementButton {
  return {
    label: button.label.trim(),
    command: button.command.trim(),
    ...(button.reply === true ? { reply: true } : {}),
  };
}

/** 后台传来的 JSON 不受类型约束，所以形态要在运行时再判一次。 */
function modeError(mode: string): string | undefined {
  return mode === "text" || mode === "card"
    ? undefined
    : `形式只能为 text 或 card（收到：${mode}）`;
}

function lengthError(
  name: string,
  value: string,
  max: number,
): string | undefined {
  return value.length > max
    ? `${name}最多 ${max} 个字（收到 ${value.length} 个）`
    : undefined;
}

function buttonsError(
  buttons: readonly AnnouncementButton[],
): string | undefined {
  if (buttons.length > MAX_ANNOUNCEMENT_BUTTONS) {
    return `按钮最多 ${MAX_ANNOUNCEMENT_BUTTONS} 个（收到 ${buttons.length} 个）`;
  }
  for (const { label, command } of buttons) {
    if (label.length === 0) {
      return "按钮文字不能为空";
    }
    if (label.length > BUTTON_LABEL_MAX) {
      return `按钮文字最多 ${BUTTON_LABEL_MAX} 个字（收到：${label}）`;
    }
    if (command.length === 0) {
      return `按钮「${label}」没有指令`;
    }
  }
  return undefined;
}

/* ------------------------------ 审计里的描述 ------------------------------ */

export function describeContent(content: AnnouncementContent): string {
  return [
    content.mode === "card" ? "卡片" : "纯文本",
    ...(content.image ? ["图片"] : []),
    ...(content.quote !== undefined ? ["引用块"] : []),
    ...(content.buttons.length > 0 ? [`${content.buttons.length} 个按钮`] : []),
    ...(content.mentionAll ? ["@全体"] : []),
    ...(content.reference ? ["引用回复"] : []),
  ].join("、");
}

export function describeUpdate(
  before: ScheduledAnnouncement,
  after: ScheduledAnnouncement,
): string {
  const changes: string[] = [];
  if (before.cron !== after.cron) {
    changes.push(`时间表 ${before.cron} → ${after.cron}`);
  }
  if (before.enabled !== after.enabled) {
    changes.push(after.enabled ? "启用" : "停用");
  }
  if (before.content.text !== after.content.text) {
    changes.push("正文");
  }
  if (before.content.mode !== after.content.mode) {
    changes.push(`形式 ${before.content.mode} → ${after.content.mode}`);
  }
  if (before.content.title !== after.content.title) {
    changes.push(`标题 → ${after.content.title}`);
  }
  if (before.content.quote !== after.content.quote) {
    changes.push("引用块");
  }
  if (before.content.buttons.length !== after.content.buttons.length) {
    changes.push(`按钮 ${before.content.buttons.length} → ${after.content.buttons.length}`);
  }
  if (before.content.image?.file !== after.content.image?.file) {
    changes.push(after.content.image ? "图片" : "移除图片");
  }
  if (before.content.mentionAll !== after.content.mentionAll) {
    changes.push(after.content.mentionAll ? "开 @全体" : "关 @全体");
  }
  if (before.content.reference !== after.content.reference) {
    changes.push(after.content.reference ? "开引用回复" : "关引用回复");
  }
  return changes.length > 0 ? `修改：${changes.join("、")}` : "修改：无变化";
}
