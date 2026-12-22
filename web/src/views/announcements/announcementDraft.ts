import type { AdminApiAnnouncementInput, AdminApiAnnouncementItem } from "@/api/admin";
import { announcementImageUrl } from "@/api/admin/announcements";

/** 定时发言表单里正在填的内容。 */
export interface AnnouncementDraft {
  cron: string;
  mode: "text" | "card";
  title: string;
  text: string;
  quote: string;
  reference: boolean;
  mentionAll: boolean;
  /** 按钮每行一个：`按钮文字 指令`（最多 5 个）。 */
  buttonsText: string;
  image: DraftImage;
}

/** 图片的改动：保存时才上传或去掉。 */
export interface DraftImage {
  /** 预览地址（已保存的图，或刚选的文件）；空 = 没有图片。 */
  url: string;
  /** 刚选的文件内容（base64）；没有 = 没换。 */
  data?: string;
}

const MAX_BUTTONS = 5;
const IMAGE_TYPES = ["image/png", "image/jpeg"];
const IMAGE_MAX_BYTES = 5 * 1_024 * 1_024;

/** 读选中的图片；不能用的返回原因（服务端还会按文件头再查一遍）。 */
export async function readImage(file: File): Promise<DraftImage | string> {
  if (!IMAGE_TYPES.includes(file.type)) {
    return "只支持 png 和 jpg 图片。";
  }
  if (file.size > IMAGE_MAX_BYTES) {
    return "图片不能超过 5 MB。";
  }
  const url = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
  const data = url.slice(url.indexOf(",") + 1);
  return data.length > 0 ? { url, data } : "这张图片读不出来，换一张试试。";
}

export function emptyDraft(): AnnouncementDraft {
  return {
    cron: "",
    mode: "text",
    title: "",
    text: "",
    quote: "",
    reference: false,
    mentionAll: false,
    buttonsText: "",
    image: { url: "" },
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
    mentionAll: item.mentionAll,
    buttonsText: item.buttons
      .map((button) => `${button.label} ${button.command}`)
      .join("\n"),
    image: { url: item.image ? announcementImageUrl(item) : "" },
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
      mentionAll: draft.mentionAll,
      buttons,
    },
  };
}
