import {
  escapeCardText,
  renderCard,
  type CardButton,
} from "../../bot/cardTemplate.js";
import { viewButton, type CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { FaqContext } from "./context.js";
import type { PrivateFaq } from "./faqService.js";

/** 每页条数：两行数字按钮放得下。 */
const PAGE_SIZE = 10;
const BUTTONS_PER_ROW = 5;

/** 问答列表：问题写在正文里，按钮只放序号（按钮放不下长文字）。 */
export function faqListCard(ctx: FaqContext, page = 1): CardResult {
  const faqs = ctx.privateFaq?.listEnabled() ?? [];
  if (faqs.length === 0) {
    return result(
      false,
      renderCard({
        title: "常见问答",
        lines: ["还没有常见问答。"],
        rows: [[menuButton()]],
      }),
    );
  }
  const pageCount = Math.ceil(faqs.length / PAGE_SIZE);
  const current = Math.min(Math.max(1, page), pageCount);
  const start = (current - 1) * PAGE_SIZE;
  const navigation: CardButton[] = [];
  if (current > 1) {
    navigation.push(viewButton("prev", "上一页", "faq", "page", current - 1));
  }
  if (current < pageCount) {
    navigation.push(viewButton("next", "下一页", "faq", "page", current + 1));
  }
  navigation.push(menuButton());
  return result(
    true,
    choiceCard(
      pageCount > 1 ? `常见问答（${current}/${pageCount}）` : "常见问答",
      "点序号看回答，也可以直接把问题发给我。",
      faqs.slice(start, start + PAGE_SIZE),
      navigation,
      start,
    ),
  );
}

export function faqAnswerCard(faq: PrivateFaq): RichMessage {
  return renderCard({
    title: escapeCardText(faq.question),
    // 回答是平台超管写的，保留其中的 Markdown（链接、加粗）
    lines: faq.answer.split("\n"),
    rows: [[viewButton("list", "更多问答", "faq", "page", 1), menuButton()]],
  });
}

/** 私信提问的回复；没有匹配的问答时返回 `undefined`，由调用方按原来的方式处理。 */
export function answerPrivateQuestion(
  ctx: FaqContext,
  message: string,
): RichMessage | undefined {
  const matches = ctx.privateFaq?.match(message) ?? [];
  const [first] = matches;
  if (!first) {
    return undefined;
  }
  return matches.length === 1
    ? faqAnswerCard(first)
    : choiceCard("你想问哪一个？", "点序号看回答。", matches, [
        viewButton("list", "更多问答", "faq", "page", 1),
      ]);
}

function choiceCard(
  title: string,
  hint: string,
  faqs: readonly PrivateFaq[],
  navigation: readonly CardButton[],
  offset = 0,
): RichMessage {
  const buttons = faqs.map((faq, index) =>
    viewButton(faq.id, String(offset + index + 1), "faq", "show", faq.id),
  );
  const rows: CardButton[][] = [];
  for (let at = 0; at < buttons.length; at += BUTTONS_PER_ROW) {
    rows.push(buttons.slice(at, at + BUTTONS_PER_ROW));
  }
  return renderCard({
    title,
    lines: [
      ...faqs.map(
        (faq, index) =>
          `${offset + index + 1}. ${escapeCardText(faq.question)}`,
      ),
      "",
      hint,
    ],
    rows: [...rows, [...navigation]],
  });
}

function menuButton(): CardButton {
  return viewButton("menu", "常用菜单", "menu", "open", "main");
}

function result(ok: boolean, rich: RichMessage): CardResult {
  return { ok, text: rich.text, rich };
}
