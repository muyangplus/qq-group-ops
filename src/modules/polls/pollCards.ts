import { encodeCallback } from "../../bot/callbackData.js";
import {
  CARD_BUTTON_LABEL_MAX,
  CARD_MAX_BUTTONS_PER_ROW,
  CARD_MAX_ROW_TEXT_LENGTH,
  CARD_MAX_ROWS,
  escapeCardText,
  renderCard,
  type CardButton,
} from "../../bot/cardTemplate.js";
import { cardFromText, viewButton, type CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type { Poll, PollTally } from "./poll.js";

export const POLL_NAMESPACE = "poll";

/** 发到群里的投票卡。 */
export function pollCard(poll: Poll): RichMessage {
  return renderCard({
    title: "群投票",
    lines: [
      `**${escapeCardText(poll.title)}**`,
      "",
      ...poll.options.map(
        (option, index) => `${index + 1}. ${escapeCardText(option)}`,
      ),
      "",
      `每人一票，截止前可更改选择。${deadline(poll)}`,
    ],
    rows: [...optionRows(poll), [resultButton(poll, "查看票数")]],
    footer: [`投票编号：#${poll.code}`],
  });
}

/** 票数卡：进行中带投票按钮（原卡可能已经被刷上去了），结束后只有结果。 */
export function pollResultCard(
  poll: Poll,
  tally: PollTally,
  open: boolean,
): RichMessage {
  return renderCard({
    title: open ? "当前票数" : "投票结果",
    lines: [
      `**${escapeCardText(poll.title)}**`,
      "",
      ...poll.options.map((option, index) => {
        const count = tally.counts[index] ?? 0;
        const share =
          tally.total === 0 ? 0 : Math.round((count / tally.total) * 100);
        return `${index + 1}. ${escapeCardText(option)}：${count} 票（${share}%）`;
      }),
      "",
      `共 ${tally.total} 票。${open ? deadline(poll) : verdict(poll, tally)}`,
    ],
    ...(open
      ? { rows: [...optionRows(poll), [resultButton(poll, "查看票数")]] }
      : {}),
    footer: [`投票编号：#${poll.code}`],
  });
}

/** 管理员的投票列表；`polls` 不超过 4 个。 */
export function pollListCard(
  polls: readonly { poll: Poll; open: boolean; total: number }[],
  usage: string,
): CardResult {
  const help = [viewButton("help", "帮助", "help", "topic", "vote")];
  if (polls.length === 0) {
    return cardFromText("群投票", `本群暂无投票。\n\n${usage}`, { rows: [help] });
  }
  return cardFromText(
    "群投票",
    polls
      .flatMap(({ poll, open, total }, index) => [
        `${index + 1}. **${escapeCardText(poll.title)}**（#${poll.code}）`,
        `${open ? `进行中，${deadline(poll)}` : "已结束。"}已投 ${total} 票。`,
      ])
      .join("\n"),
    {
      rows: [
        ...polls.map(({ poll, open }, index) => [
          resultButton(poll, `查看票数${index + 1}`, `result-${index}`),
          ...(open ? [endButton(poll, `结束${index + 1}`, `end-${index}`)] : []),
        ]),
        help,
      ],
    },
  );
}

/** 选项按钮：文字放得下就直接写选项，放不下就写序号。 */
function optionRows(poll: Poll): CardButton[][] {
  const byText = packRows(poll, poll.options);
  return (
    byText ??
    packRows(
      poll,
      poll.options.map((_option, index) => `选${index + 1}`),
    )!
  );
}

/** 按顺序往行里排；留一行给「看票数」，排不下返回 `undefined`。 */
function packRows(
  poll: Poll,
  labels: readonly string[],
): CardButton[][] | undefined {
  if (labels.some((label) => label.length > CARD_BUTTON_LABEL_MAX)) {
    return undefined;
  }
  const rows: CardButton[][] = [];
  let width = 0;
  for (const [index, label] of labels.entries()) {
    const button: CardButton = {
      id: `option-${index}`,
      label,
      style: 1,
      callbackData: encodeCallback(POLL_NAMESPACE, "vote", poll.code, index),
    };
    const row = rows.at(-1);
    if (
      row &&
      row.length < CARD_MAX_BUTTONS_PER_ROW &&
      width + label.length <= CARD_MAX_ROW_TEXT_LENGTH
    ) {
      row.push(button);
      width += label.length;
    } else {
      rows.push([button]);
      width = label.length;
    }
  }
  return rows.length < CARD_MAX_ROWS ? rows : undefined;
}

function resultButton(poll: Poll, label: string, id = "result"): CardButton {
  return viewButton(id, label, POLL_NAMESPACE, "result", poll.code);
}

function endButton(poll: Poll, label: string, id: string): CardButton {
  return {
    ...viewButton(id, label, POLL_NAMESPACE, "end", poll.code),
    modal: {
      content: "结束后无法继续投票，结果将发送到群。",
      confirmText: "结束",
      cancelText: "取消",
    },
  };
}

/** `12-23 18:00 截止。`（展示时区）。 */
function deadline({ endsAt }: Poll): string {
  return `${formatDisplayTime(endsAt).slice("YYYY-".length, -":ss".length)} 截止。`;
}

function verdict(poll: Poll, { leaders }: PollTally): string {
  if (leaders.length === 0) {
    return "无人投票。";
  }
  const names = leaders
    .map((index) => escapeCardText(poll.options[index] ?? ""))
    .join("、");
  return leaders.length === 1 ? `得票最多：${names}。` : `并列最多：${names}。`;
}
