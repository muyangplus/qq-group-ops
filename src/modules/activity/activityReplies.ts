import {
  escapeCardText,
  renderCard,
  type CardButton,
  type CardSpec,
} from "../../bot/cardTemplate.js";
import { viewButton, type CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { ActivityContext } from "./context.js";

/** 活动指令 / 回调共用的反馈卡片：不存在、无权限、操作结果。 */

export function cardResult(rich: RichMessage, ok = true): CardResult {
  return { ok, text: rich.text, rich };
}

export function renderResult(spec: CardSpec, ok = true): CardResult {
  return cardResult(renderCard(spec), ok);
}

export function activityHelpButton(label = "活动帮助"): CardButton {
  return viewButton("help", label, "help", "topic", "activity");
}

/** 短码缺失或无效时的统一卡片。 */
export function activityNotFoundCard(code: string | undefined): CardResult {
  return renderResult(
    {
      title: "活动不存在",
      lines: [
        `没有找到活动：${escapeCardText(code ?? "") || "（空短码）"}`,
        "短码形如 #A7K2Q9，可从活动列表或活动卡片上复制。",
      ],
      rows: [[activityHelpButton()]],
    },
    false,
  );
}

export function activityDeniedCard(reason: string): CardResult {
  return renderResult(
    { title: "权限不足", lines: [reason], rows: [[activityHelpButton()]] },
    false,
  );
}

/** 群里操作时首行单独 @ 操作人；私聊没有这一行。 */
export function mentionLines(
  ctx: ActivityContext,
  replyGroupId: string | undefined,
  userId: string,
): string[] {
  const mention = ctx.helpers.mention(replyGroupId, userId).trimEnd();
  return mention ? [mention] : [];
}

/** 只有一句结果的反馈卡。 */
export function activityNoticeCard(
  ctx: ActivityContext,
  { replyGroupId, userId }: { replyGroupId?: string | undefined; userId: string },
  body: string,
): CardResult {
  return renderResult({
    title: "活动操作",
    lines: [...mentionLines(ctx, replyGroupId, userId), body],
    rows: [[activityHelpButton()]],
  });
}
