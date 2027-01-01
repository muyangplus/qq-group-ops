/** 定时发言的卡片：真正发出去的消息，以及给操作者看的预览。 */

import {
  CARD_MAX_BUTTONS_PER_ROW,
  CARD_MAX_ROW_TEXT_LENGTH,
  quoteCardLines,
  renderCard,
  type CardButton,
} from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type {
  AnnouncementButton,
  AnnouncementContent,
  ScheduledAnnouncement,
} from "./announcementModel.js";
import { minuteKeyOf } from "./cron.js";

/** 按卡片标准把按钮打包成行：每行 ≤5 个、且一行文字总长 ≤12 字。 */
export function packButtonRows(
  buttons: readonly AnnouncementButton[],
): CardButton[][] {
  const rows: CardButton[][] = [];
  let current: CardButton[] = [];
  let width = 0;
  for (const [index, button] of buttons.entries()) {
    const label = button.label.trim();
    if (
      current.length >= CARD_MAX_BUTTONS_PER_ROW ||
      (current.length > 0 && width + label.length > CARD_MAX_ROW_TEXT_LENGTH)
    ) {
      rows.push(current);
      current = [];
      width = 0;
    }
    current.push({
      id: `announce-btn-${index + 1}`,
      label,
      command: button.command.trim(),
      ...(button.reply === true ? { reply: true } : {}),
    });
    width += label.length;
  }
  if (current.length > 0) {
    rows.push(current);
  }
  return rows;
}

/**
 * 把一条定时发言渲染成要发出去的消息（**预览与真实发送共用这一份**，
 * 避免「预览好看、发出去是另一张卡」）。
 */
export function renderAnnouncementMessage(
  content: AnnouncementContent,
): RichMessage {
  if (content.mode === "text") {
    return { markdown: content.text, text: content.text };
  }
  const lines: string[] = [content.text];
  if (content.quote !== undefined) {
    lines.push("", ...quoteCardLines(content.quote));
  }
  return renderCard({
    title: content.title,
    lines,
    rows: packButtonRows(content.buttons),
  });
}

export interface AnnouncementPreviewOptions {
  announcement: ScheduledAnnouncement;
  groupLabel: string;
  globalEnabled: boolean;
  nextTimes: readonly Date[];
  /** 卡片标题；缺省「定时发言预览」。 */
  title?: string | undefined;
}

/** 指令层 / 后台回给操作者的预览卡：形态、cron 与**后五次执行时间**。 */
export function renderAnnouncementPreview(
  options: AnnouncementPreviewOptions,
): RichMessage {
  const { content } = options.announcement;
  const title = options.title ?? "定时发言预览";
  const lines = [
    ...settingLines(options),
    "",
    ...nextTimeLines(options.nextTimes),
    ...(options.globalEnabled
      ? []
      : ["", "⚠️ 定时发言**总开关**已关闭，该任务不会触发。"]),
    "",
    "**即将发出的内容**：",
    ...(content.image ? ["（先发送一张图片）"] : []),
    content.text,
    ...(content.quote !== undefined ? quoteCardLines(content.quote) : []),
  ];
  const body = lines.join("\n");
  return { markdown: `## ${title}\n${body}`, text: `【${title}】\n${body}` };
}

function settingLines(options: AnnouncementPreviewOptions): string[] {
  const { cron, enabled, content } = options.announcement;
  const { buttons, quote } = content;
  const shape = content.mode === "card" ? "卡片" : "纯文本";
  const lines = [
    `**范围**：${options.groupLabel}`,
    `**时间表**：\`${cron}\`（本地时区）`,
    `**形式**：${shape}${buttons.length > 0 ? ` + ${buttons.length} 个按钮` : ""}`,
    `**状态**：${enabled ? "已启用" : "已停用"}`,
  ];
  if (content.image) {
    lines.push(`**图片**：${Math.ceil(content.image.bytes / 1_024)} KB，可在管理后台查看和更换`);
  }
  if (quote !== undefined) {
    lines.push(`**引用块**：${quote.split("\n")[0] ?? ""}`);
  }
  if (buttons.length > 0) {
    lines.push(`**按钮**：${buttons.map(describeButton).join("、")}`);
  }
  if (content.mentionAll) {
    lines.push("**@全体成员**：按时间表发送时 @（每群每天 1 次，需先开启总开关）");
  }
  if (content.reference) {
    lines.push("**引用回复**：不保证成功（仅当 5 分钟内本群有机器人消息时生效）");
  }
  return lines;
}

function describeButton(button: AnnouncementButton): string {
  return `${button.label}（\`${button.command}\`${button.reply === true ? " 带引用" : ""}）`;
}

function nextTimeLines(times: readonly Date[]): string[] {
  if (times.length === 0) {
    return [
      "**后五次执行时间**：无法计算（表达式的日期组合不存在，例如 2 月 30 日）",
    ];
  }
  return [
    "**后五次执行时间**：",
    ...times.map((time) => `· ${minuteKeyOf(time)}`),
  ];
}
