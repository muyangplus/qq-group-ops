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
    title: "你好，我是群管理机器人",
    lines: [
      "先绑定你的 QQ 号，才能报名活动、查自己的记录：",
      "**/bind qq 你的QQ号**",
      "",
      "绑好以后发 /menu 看能做什么。",
    ],
    rows: [
      [
        actionButton("bind", "绑定QQ号", "/bind qq ", { fillOnly: true }),
        actionButton("menu", "看菜单", "/menu"),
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
      "要让它开始管群，还差几步（要由群主或群管理员来做）：",
      "1. 在 QQ 群设置里把机器人设为**管理员**，否则不能审批、撤回和禁言；",
      "2. 在机器人的设置里打开**接收所有消息**，否则只看得到 @ 它的消息；",
      "3. 在群里发 **/bind group 群号**；",
      "4. 在群里发 **/rules** 设置入群审批和关键词。",
      "",
      "提示没有权限时，请找机器人的管理员开通。",
    ],
  });
}
