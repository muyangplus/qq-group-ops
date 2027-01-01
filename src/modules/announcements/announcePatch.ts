import { TOGGLE_OFF, TOGGLE_ON } from "../../bot/commandKit.js";
import {
  MAX_ANNOUNCEMENT_BUTTONS,
  type AnnouncementButton,
  type AnnouncementContentInput,
  type AnnouncementPatch,
  type ScheduledAnnouncement,
} from "./scheduledAnnouncements.js";

export type PatchResult =
  | { ok: true; patch: AnnouncementPatch }
  | { ok: false; error: string };

type FieldParser = (value: string, task: ScheduledAnnouncement) => PatchResult;

const fail = (error: string): PatchResult => ({ ok: false, error });
const content = (input: AnnouncementContentInput): PatchResult => ({
  ok: true,
  patch: { content: input },
});

const CLEAR_WORDS = new Set(["clear", "-", "清空"]);

/** `set` 支持的字段（含中文别名）→ 解析函数。 */
const FIELD_PARSERS: ReadonlyMap<string, FieldParser> = new Map(
  (
    [
      [["cron", "时间", "时间表"], (value) => ({ ok: true, patch: { cron: value } })],
      [["text", "正文"], (value) => content({ text: value })],
      [["title", "标题"], (value) => content({ title: value })],
      [["quote", "引用"], (value) => content({ quote: value })],
      [["mode", "形态"], parseMode],
      [["ref", "引用回复"], parseReference],
      [["btn", "按钮"], parseButtons],
      [["image", "图片"], parseImage],
      [["atall", "mentionall", "@全体"], parseMentionAll],
    ] satisfies [string[], FieldParser][]
  ).flatMap(([names, parser]) =>
    names.map((name): [string, FieldParser] => [name, parser]),
  ),
);

/** `set <编号> 字段=值` → 服务层接受的 patch；`field` 需已转小写。 */
export function toPatch(
  field: string,
  value: string,
  task: ScheduledAnnouncement,
): PatchResult {
  const parser = FIELD_PARSERS.get(field);
  if (!parser) {
    return fail(
      `无法识别的字段「${field}」。可用：cron / text / title / quote / mode / ref / btn / image / atall` +
        `（例：/announce set 1 cron=0 9 * * *）`,
    );
  }
  return parser(value, task);
}

function parseMode(value: string): PatchResult {
  switch (value.toLowerCase()) {
    case "card":
    case "卡片":
      return content({ mode: "card" });
    case "text":
    case "纯文本":
    case "文本":
      return content({ mode: "text" });
    default:
      return fail("形式只能为 card（卡片）或 text（纯文本）。");
  }
}

function parseReference(value: string): PatchResult {
  const word = value.toLowerCase();
  if (TOGGLE_ON.has(word)) {
    return content({ reference: true });
  }
  if (TOGGLE_OFF.has(word)) {
    return content({ reference: false });
  }
  return fail("引用回复只能为 on 或 off。");
}

function parseMentionAll(value: string): PatchResult {
  const word = value.toLowerCase();
  if (TOGGLE_ON.has(word)) {
    return content({ mentionAll: true });
  }
  return TOGGLE_OFF.has(word)
    ? content({ mentionAll: false })
    : fail("@全体 只能为 on 或 off。");
}

/** 指令里收不到图片文件，只能去掉。 */
function parseImage(value: string): PatchResult {
  return CLEAR_WORDS.has(value.toLowerCase())
    ? content({ image: null })
    : fail("图片需在管理后台「定时发言」页上传；此处仅支持用 image=clear 移除。");
}

/** `btn=` 的值：`<按钮文字> <指令>` 追加一个；`clear` / `-` 清空。 */
function parseButtons(value: string, task: ScheduledAnnouncement): PatchResult {
  const trimmed = value.trim();
  if (CLEAR_WORDS.has(trimmed.toLowerCase())) {
    return content({ buttons: [] });
  }
  // 值已去掉首尾空白，所以只要中间有空白，两边就都非空
  const separator = trimmed.search(/\s/u);
  if (separator < 0) {
    return fail("按钮格式为「按钮文字 指令」，例如：btn=查看 /activity");
  }
  const existing = task.content.buttons;
  if (existing.length >= MAX_ANNOUNCEMENT_BUTTONS) {
    return fail(
      `按钮最多 ${MAX_ANNOUNCEMENT_BUTTONS} 个（请先用 btn=clear 清空后再添加）。`,
    );
  }
  const button: AnnouncementButton = {
    label: trimmed.slice(0, separator),
    command: trimmed.slice(separator).trim(),
  };
  return content({ buttons: [...existing, button] });
}
