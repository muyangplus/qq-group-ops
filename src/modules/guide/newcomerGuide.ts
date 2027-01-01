import { actionButton } from "../../bot/commandKit.js";
import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";

/**
 * 加好友、机器人进群后的使用引导（ADR-0110）。
 *
 * QQ 没有「好友申请」「邀请机器人进群」的审批接口，事件到的时候已经加上了，
 * 能做的只有告诉对方接下来怎么用。
 */
export function newFriendCard(): RichMessage {
  return renderCard({
    title: "欢迎使用群管理机器人",
    lines: [
      "绑定 QQ号后，可报名活动和查询个人记录：",
      "**/bind qq 你的QQ号**",
      "",
      "绑定后发送 /menu 查看可用功能。",
    ],
    rows: [
      [
        actionButton("bind", "绑定QQ号", "/bind qq ", { fillOnly: true }),
        actionButton("menu", "打开菜单", "/menu"),
      ],
    ],
  });
}

/** 发给把机器人拉进群的人；群里不发，免得打扰成员（ADR-0074）。 */
export function botJoinedGroupCard(group: string): RichMessage {
  return renderCard({
    title: "机器人已进群",
    lines: [
      `**群**：${escapeCardText(group)}`,
      "",
      "开始使用前，请由群主或群管理员完成以下设置：",
      "1. 在 QQ 群设置中将机器人设为**管理员**，否则无法审批、撤回和禁言；",
      "2. 在机器人的设置中开启**接收所有消息**，否则仅能接收 @ 机器人的消息；",
      "3. 在群内发送 **/bind group 群号**；",
      "4. 在群内发送 **/rules** 设置入群审批和关键词。",
      "",
      "如提示无权限，请联系机器人的管理员开通。",
    ],
  });
}
