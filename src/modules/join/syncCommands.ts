/** `/sync`：同步官方待审批申请的指令入口。 */

import { renderCard } from "../../bot/cardTemplate.js";
import { type CommandResult, viewButton } from "../../bot/commandKit.js";
import type { JoinContext } from "./context.js";
import { syncCard } from "./reviewCommands.js";

export async function handleSync(
  ctx: JoinContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const targetGroupId = ctx.helpers.resolveTargetGroupId(groupId, parts[1]);
  if (!targetGroupId) {
    const card = renderCard({
      title: "同步官方申请",
      lines: [
        "该指令需要在群内使用，或在私信中提供群号 / #群短码。",
        "用法：/sync [#群短码|群号]",
      ],
      rows: [[viewButton("help", "指令帮助", "help", "home")]],
    });
    return { ok: false, text: card.text, rich: card };
  }
  return syncCard(ctx, targetGroupId, userId, groupId);
}
