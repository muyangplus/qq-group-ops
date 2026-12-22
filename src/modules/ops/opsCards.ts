import { viewButton, type CardResult } from "../../bot/commandKit.js";
import { renderCard, type CardButton } from "../../bot/cardTemplate.js";
import { PlatformLevel } from "../../kernel/enums.js";
import type { OpsContext } from "./context.js";

/** 运维动作的统一门槛：全局超管。回调里也要重新判一次，不能信按钮。 */
export function isSuperAdmin(ctx: OpsContext, userId: string): boolean {
  return ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin);
}

/** 「指令帮助」按钮：跳到某个主题的帮助。 */
export function helpButton(topic: string): CardButton {
  return viewButton("help", "指令帮助", "help", "topic", topic);
}

/** 「进程状态」按钮：重启 / 部署类卡片用不同的说法指向同一张卡。 */
export function procButton(label = "进程状态"): CardButton {
  return viewButton("proc", label, "status", "proc");
}

/** 拒绝卡（`ok: false`）：标题 + 一句原因 + 帮助入口。 */
export function deniedCard(
  title: string,
  text: string,
  helpTopic: string,
): CardResult {
  const card = renderCard({
    title,
    lines: [text],
    rows: [[helpButton(helpTopic)]],
  });
  return { ok: false, text: card.text, rich: card };
}
