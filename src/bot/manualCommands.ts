import type { KeyboardButton } from "../infra/qq/qqOfficial.js";
import { parseCallback, type ParsedCallback } from "./callbackData.js";
import type { RichMessage } from "./richMessages.js";

/**
 * 按钮改成「填入指令、自己发送」（ADR-0116）。
 *
 * 群里点回调按钮，别人看不到是谁点的；改成把等价指令填进输入框，由本人发出来。
 * 私信里只有自己，所以只替换原来要弹确认框的按钮：按下发送就是确认。
 *
 * 在发送前统一转换，卡片代码照常写回调按钮；没有等价指令的按钮保持原样。
 */

/**
 * 回调的等价指令；没有就返回 `undefined`。
 *
 * `groupId` 是卡片要发到的群，私信为 `undefined`。
 */
export type ManualCommandResolver = (
  parsed: ParsedCallback,
  groupId: string | undefined,
) => string | undefined;

export function preferManualCommands(
  message: RichMessage,
  groupId: string | undefined,
  resolve: ManualCommandResolver,
): RichMessage {
  if (!message.keyboard) {
    return message;
  }
  return {
    ...message,
    keyboard: {
      content: {
        rows: message.keyboard.content.rows.map((row) => ({
          buttons: row.buttons.map((button) =>
            toManualButton(button, groupId, resolve),
          ),
        })),
      },
    },
  };
}

function toManualButton(
  button: KeyboardButton,
  groupId: string | undefined,
  resolve: ManualCommandResolver,
): KeyboardButton {
  const { action } = button;
  if (groupId === undefined && action.modal === undefined) {
    return button;
  }
  const command = commandOf(button, groupId, resolve);
  if (command === undefined) {
    return button;
  }
  const { modal: _, ...rest } = action;
  return {
    ...button,
    // 点了只是填入，不能显示成「已同意」
    visitedLabel: button.label,
    action: { ...rest, type: 2, data: command, enter: false },
  };
}

function commandOf(
  { action }: KeyboardButton,
  groupId: string | undefined,
  resolve: ManualCommandResolver,
): string | undefined {
  if (action.type === 2) {
    return action.data;
  }
  const parsed = action.type === 1 ? parseCallback(action.data) : undefined;
  return parsed && resolve(parsed, groupId);
}

/** 第 1 页不写页码。 */
export function withPage(command: string, page: string | undefined): string {
  return Number(page) > 1 ? `${command} +${page}` : command;
}

/** 点选一项以后的整份名单，写成 `set` 指令的取值。 */
export function toggledList(current: readonly string[], item: string): string {
  const next = current.includes(item)
    ? current.filter((other) => other !== item)
    : [...current, item].sort();
  return next.length > 0 ? next.join(",") : "clear";
}
