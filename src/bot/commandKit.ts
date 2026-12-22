/**
 * 指令工具箱：结果类型、按钮与卡片包装、通用参数解析。
 *
 * 只放**与业务无关**的东西；某个模块自己的文案 / 解析放进该模块（如 `modules/rules/ruleFormat.ts`）。
 */

import type { KeyboardModal } from "../infra/qq/qqOfficial.js";
import { formatDisplayTime } from "../kernel/timeFormat.js";
import { encodeCallback } from "./callbackData.js";
import {
  type CardButton,
  type CardButtonStyle,
  escapeCardText,
  renderCard,
} from "./cardTemplate.js";
import type { RichMessage } from "./richMessages.js";

export const MAX_MUTE_DURATION_SECONDS = 30 * 24 * 60 * 60;

export interface CommandResult {
  ok: boolean;
  text: string;
  /** 富回复（Markdown + 按钮 + 纯文本降级）；缺省时只发 text。 */
  rich?: RichMessage | undefined;
  /**
   * §B4 群内静默：`true` 表示**不往群里发任何消息**（`gatewayRunner` 跳过 `sendReply`）。
   *
   * 只用于「群里点报名 / 群里手输 `/activity join|quit`」这类**结果只能私信**的动作；
   * 私聊路径不使用该字段（私聊里原地回复）。
   */
  silent?: boolean | undefined;
  /**
   * §F1：`true` 时群内回复**不自动 @ 发起人**（仅 `test` 模块使用）。
   *
   * 默认 `undefined` = 群内发送层会在卡片首行加 `<@!发起人>`。
   */
  noMention?: boolean | undefined;
}

/**
 * 卡片标准下的指令结果（见 `docs/CARD-STANDARD.md`）：**所有指令都必须给出卡片**，
 * 因此 `rich` 在这里是必填的，回调 renderer 可以直接拿它发送。
 */
export interface CardResult {
  ok: boolean;
  text: string;
  rich: RichMessage;
  /** §B4 群内静默（与 `CommandResult.silent` 同义）。 */
  silent?: boolean | undefined;
  /** §F1 群内回复不自动 @ 发起人（仅 `test` 模块使用）。 */
  noMention?: boolean | undefined;
}

export function normalize(value: string | undefined): string {
  return (value ?? "").toLowerCase();
}

/** 查看/导航类按钮（标准：点击即回包 + 重发卡片）。 */
export function viewButton(
  id: string,
  label: string,
  namespace: string,
  action: string,
  ...args: readonly (string | number)[]
): CardButton {
  return {
    id,
    label,
    callbackData: encodeCallback(namespace, action, ...args),
  };
}

/** 带回调 data 与可选 `modal` 二次确认的按钮（预览/恢复这类不可逆动作）。 */
export function viewButtonWithOptions(
  id: string,
  label: string,
  callbackData: string,
  options: { modal?: KeyboardModal } = {},
): CardButton {
  return {
    id,
    label,
    callbackData,
    ...(options.modal !== undefined ? { modal: options.modal } : {}),
  };
}

/** 执行动作类按钮（标准：点击=发送指令，与手输同一条权限/审计路径）。 */
export function actionButton(
  id: string,
  label: string,
  command: string,
  options: {
    style?: CardButtonStyle;
    modal?: KeyboardModal;
    /** `true` = 只把指令填进输入框，等用户补参数后自己发（需要用户补数字/自由文本时用）。 */
    fillOnly?: boolean;
  } = {},
): CardButton {
  return {
    id,
    label,
    command,
    ...(options.style !== undefined ? { style: options.style } : {}),
    ...(options.modal !== undefined ? { modal: options.modal } : {}),
    ...(options.fillOnly === true ? { fillOnly: true } : {}),
  };
}

/**
 * 把已有文本结果包成卡片：正文行沿用原文本，因此**纯文本降级与旧输出等价**，
 * 按钮只是在此之上加的可选交互。
 */
export function cardFromText(
  title: string,
  text: string,
  options: {
    rows?: readonly (readonly CardButton[])[];
    footer?: readonly string[];
  } = {},
): CardResult {
  const rich = renderCard({
    title,
    lines: text.split("\n"),
    ...(options.rows ? { rows: options.rows } : {}),
    ...(options.footer ? { footer: options.footer } : {}),
  });
  return { ok: true, text: rich.text, rich };
}

export function indentBlock(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");
}

export function formatList(values: readonly string[]): string {
  return values.length > 0 ? values.join(", ") : "（空）";
}

export function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 定制卡包装：用指定标题、按钮与页脚包装已有指令结果。
 *
 * 正文沿用 `result.text`，因此**纯文本降级与旧输出等价**；已经自带卡片的直接返回。
 * §卡片规范 v2：页脚缺省为空（不再追加「按钮不可用时可直接输入指令」这类引导行）。
 */
export function cardify(
  title: string,
  result: CommandResult,
  rows: readonly (readonly CardButton[])[],
  footer: readonly string[] = [],
): CardResult {
  if (result.rich) {
    return {
      ok: result.ok,
      text: result.text,
      rich: result.rich,
      ...(result.silent !== undefined ? { silent: result.silent } : {}),
      ...(result.noMention !== undefined ? { noMention: result.noMention } : {}),
    };
  }
  const card = cardFromText(title, result.text, { rows, footer });
  return {
    ok: result.ok,
    text: card.text,
    rich: card.rich,
    ...(result.silent !== undefined ? { silent: result.silent } : {}),
    ...(result.noMention !== undefined ? { noMention: result.noMention } : {}),
  };
}

/** 定制卡包装（异步结果版：handler 是 async 时用）。 */
export async function cardifyAsync(
  title: string,
  result: Promise<CommandResult>,
  rows: readonly (readonly CardButton[])[],
  footer?: readonly string[],
): Promise<CommandResult> {
  return cardify(title, await result, rows, footer);
}

/**
 * 结果反馈里的操作人提及：**群内**用 QQ 提及单独一行（`<@!userId>`），私聊返回空串
 * （私聊里操作人就是接收者本人）。提及必须原样输出，不能做 markdown 转义。
 */
export function mention(
  replyGroupId: string | undefined,
  userId: string,
): string {
  return replyGroupId ? `<@!${userId}>\n` : "";
}

/**
 * 全量卡片兜底（卡片标准的不变量）：任何还没做定制卡的指令结果都包成卡片，
 * 并附上「待审批 / 群规则 / 帮助」这类常用入口。
 *
 * `silent` 必须原样保留，否则「群里静默、结果只私信」会在兜底包卡片时失效。
 */
export function ensureCard(
  title: string | undefined,
  result: CommandResult,
  groupId: string | undefined,
): CommandResult {
  if (result.rich) {
    return result;
  }
  const nav: CardButton[] = [];
  if (groupId) {
    nav.push(viewButton("pending", "待审批", "pending", "page", groupId, 1));
    nav.push(viewButton("rules", "群规则", "rules", "view", groupId));
  }
  nav.push(viewButton("help", "指令帮助", "help", "home"));
  const card = cardFromText(title ?? "指令结果", result.text, {
    rows: [nav],
  });
  return {
    ok: result.ok,
    text: card.text,
    rich: card.rich,
    ...(result.silent !== undefined ? { silent: result.silent } : {}),
    ...(result.noMention !== undefined ? { noMention: result.noMention } : {}),
  };
}

/**
 * 把反馈文案渲染成卡片行：如果第一行是提及（`<@!...>`），保持它单独成行且不转义，
 * 其余内容作为「**结果**：…」展示。
 *
 * 纯函数（R1 拆分时从门面搬出），供 `AdminCommandService` 与各领域模块复用。
 */
export function renderNotice(notice: string | undefined): string[] {
  if (!notice) {
    return [];
  }
  const [first = "", ...rest] = notice.split("\n");
  const lines: string[] = [];
  let body = first;
  if (body.startsWith("<@!")) {
    lines.push(body);
    body = rest.shift() ?? "";
  }
  if (body.length > 0) {
    lines.push(`**结果**：${escapeCardText(body)}`);
  }
  for (const line of rest) {
    lines.push(escapeCardText(line));
  }
  return lines;
}

/** 从官方 at 段（`<@!openid>` / `<@openid>`）里取出对方 id。 */
export function parseMentionTarget(text: string): string | undefined {
  const match = /<@!?([^>\s]+)>/u.exec(text);
  const value = match?.[1]?.trim();
  return value && value.length > 0 ? value : undefined;
}

/** 把 markdown 卡片正文压成纯文本降级文案（按钮不可用时的兜底）。 */
export function stripMarkdownForText(markdown: string): string {
  return markdown
    .replace(/\*\*/gu, "")
    .replace(/`/gu, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

export function bindingFailureText(): string {
  return "绑定失败：数据库写入异常，请查看服务端日志后重试。";
}

export const MAX_AUDIT_LIMIT = 50;

/**
 * 审计卡的默认每页条数（§卡片规范 v2：列表类每页目标 5 条）。
 *
 * 审计条目是纯文本行（没有条目按钮），所以可以直接按标准的 5 条执行，
 * 不受「键盘 ≤5 行 / 每行 ≤12 字」的例外约束。
 */
export const DEFAULT_AUDIT_LIMIT = 5;

export const GLOBAL_TARGETS = new Set(["all", "global", "default", "全局", "默认"]);

export const TOGGLE_ON = new Set(["on", "true", "1", "yes", "y", "开", "启用", "是"]);

export const TOGGLE_OFF = new Set(["off", "false", "0", "no", "n", "关", "关闭", "否"]);

export const CLEAR_WORDS = new Set(["clear", "清空", "默认", "reset"]);

export function isToggleValue(value: string | undefined): value is string {
  const normalized = normalize(value);
  return TOGGLE_ON.has(normalized) || TOGGLE_OFF.has(normalized);
}

export function isToggleOn(value: string): boolean {
  return TOGGLE_ON.has(normalize(value));
}

/** 逗号/顿号/空格分隔的列表。 */
export function parseList(value: string): string[] {
  return value
    .split(/[,，、\s]+/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function parsePositiveInt(field: string, value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${field} 需要正整数`);
  }
  return parsed;
}

/** `/rules all`、`/rules 全局`、`/rules set default ...` 都指向全局规则。 */
export function isGlobalTarget(value: string | undefined): boolean {
  return GLOBAL_TARGETS.has(normalize(value));
}

/** 逗号 / 顿号 / 空格分隔的字符串列表（学院、年级等）。 */
export function parseListItems(value: string): string[] {
  return value
    .split(/[,，、\s]+/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function parseToggle(field: string, value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (TOGGLE_ON.has(normalized)) {
    return true;
  }
  if (TOGGLE_OFF.has(normalized)) {
    return false;
  }
  throw new Error(`${field} 需要 on 或 off`);
}

export function parseDuration(value: string): number {
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error("禁言时长需要非负整数（秒）");
  }
  return Math.min(parsed, MAX_MUTE_DURATION_SECONDS);
}

export function clampLimit(value: string | undefined): number {
  const parsed = Number.parseInt((value ?? "").trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_AUDIT_LIMIT;
  }
  return Math.min(parsed, MAX_AUDIT_LIMIT);
}

export function formatTime(date: Date): string {
  // 展示时区默认 UTC+8（env 可配），库里仍存 UTC
  return formatDisplayTime(date);
}
