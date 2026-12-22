import type { AdminApiAnnouncementInput, AdminApiAnnouncementItem } from "@/api/admin";

/** 定时发言表单里正在填的内容。 */
export interface AnnouncementDraft {
  cron: string;
  mode: "text" | "card";
  title: string;
  text: string;
  quote: string;
  reference: boolean;
  /** 按钮每行一个：`按钮文字 指令`（最多 5 个）。 */
  buttonsText: string;
}

const MAX_BUTTONS = 5;

export function emptyDraft(): AnnouncementDraft {
  return {
    cron: "",
    mode: "text",
    title: "",
    text: "",
    quote: "",
    reference: false,
    buttonsText: "",
  };
}

/** 编辑：把已有的一条载入表单。 */
export function draftFromItem(item: AdminApiAnnouncementItem): AnnouncementDraft {
  return {
    cron: item.cron,
    mode: item.mode,
    title: item.title,
    text: item.text,
    quote: item.quote ?? "",
    reference: item.reference,
    buttonsText: item.buttons
      .map((button) => `${button.label} ${button.command}`)
      .join("\n"),
  };
}

/** 把一行写成 `文字 指令` 的按钮解析成 API 需要的形状（空行忽略）；写错时返回原因。 */
export function parseButtons(
  text: string,
): Array<{ label: string; command: string }> | string {
  const buttons: Array<{ label: string; command: string }> = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length === 0) {
      continue;
    }
    const separator = line.search(/\s/u);
    if (separator < 0) {
      return `按钮要写成「按钮文字 指令」，例如：查看 /activity（第 ${buttons.length + 1} 行）`;
    }
    // 行首尾已经 trim 过，所以空白两侧一定都有内容
    buttons.push({
      label: line.slice(0, separator),
      command: line.slice(separator).trim(),
    });
  }
  return buttons.length > MAX_BUTTONS
    ? `按钮最多 ${MAX_BUTTONS} 个（卡片一行放不下更多了）。`
    : buttons;
}

/** 表单 → 请求体；不合法时返回要显示的原因（本地拦住，不发请求）。 */
export function draftToRequest(
  draft: AnnouncementDraft,
): { cron: string; content: AdminApiAnnouncementInput } | string {
  const buttons = parseButtons(draft.buttonsText);
  if (typeof buttons === "string") {
    return buttons;
  }
  const cron = draft.cron.trim();
  if (cron.length === 0) {
    return "时间表要写标准 cron 5 段，例如：0 9 * * *";
  }
  const title = draft.title.trim();
  const quote = draft.quote.trim();
  return {
    cron,
    content: {
      mode: draft.mode,
      ...(title.length > 0 ? { title } : {}),
      text: draft.text,
      ...(quote.length > 0 ? { quote } : {}),
      reference: draft.reference,
      buttons,
    },
  };
}
