/** 平台事件（协议无关）：接入层产出、路由层消费。 */

import type { SharedCard } from "./models.js";

export interface GroupMessageEvent {
  type: "group_message";
  groupId: string;
  userId: string;
  messageId: string;
  content: string;
  /** 发言人的 QQ 昵称（官方 `author.username`），官方没给就没有。 */
  nickname?: string | undefined;
  /** 发言人的头像地址（官方 `author.avatar`），官方没给就没有。 */
  avatarUrl?: string | undefined;
  /**
   * 这条消息是不是**真的 @ 了机器人**。
   *
   * 来源两个（任一成立即真）：官方事件类型是 `GROUP_AT_MESSAGE_CREATE`（只有被 @ 才会推），
   * 或正文开头剥掉了一个提及前缀（全量消息通道里客户端也会带 `<@!botid>`）。
   *
   * **为什么必须有它**：全量消息模式（官方 `GROUP_MESSAGE_CREATE`，群管理里开了「接收所有消息」）
   * 下，图片 / 文件 / 语音的正文就是空的 —— 只有真正 @ 了机器人时，空正文才该被当成
   * 「空 @机器人 → 回主菜单」；否则一次发 N 张图片就会回 N 张菜单卡、@ 用户 N 次
   * （真机反馈 2026-10-12）。缺省 `false`（老映射器 / 单测不必每条都填）。
   */
  mentioned?: boolean | undefined;
  /** 官方给的发送时间。 */
  sentAt?: Date | undefined;
  /** 群主、QQ 群管理员或其他机器人发的。 */
  fromStaff?: boolean | undefined;
  /** 分享卡片（含合并转发里的，不含引用别人的）。 */
  cards?: readonly SharedCard[] | undefined;
  /** 合并转发的聊天记录里的文字。 */
  forwardedTexts?: readonly string[] | undefined;
}

export interface JoinRequestEvent {
  type: "join_request";
  groupId: string;
  userId: string;
  requestId: string;
  reason?: string;
  /** 申请人昵称（官方 `username`）。 */
  applicantName?: string;
  /** 入群验证方式：`verify_message` / `admin_review_qa`。 */
  verifyMethod?: string;
  /** 申请来源：`self_apply` / `invited`。 */
  applySource?: string;
  /** 管理员问答的题目（`admin_review_qa` 时携带）。 */
  questions?: readonly string[];
}

export interface PrivateMessageEvent {
  type: "private_message";
  userId: string;
  messageId: string;
  content: string;
  /** 同 `GroupMessageEvent.nickname`。 */
  nickname?: string | undefined;
  /** 同 `GroupMessageEvent.avatarUrl`。 */
  avatarUrl?: string | undefined;
}

export interface AdminCommandEvent {
  type: "admin_command";
  groupId: string;
  userId: string;
  text: string;
}

/**
 * 互动事件（官方 `INTERACTION_CREATE`）：用户在消息里点了按钮。
 *
 * `interactionId` 既用于回包（`PUT /interactions/{id}`），也可以直接当 `msg_id`
 * 发一条**被动消息** —— 这是官方唯一的"回调回复"方式（没有更新原消息的接口）。
 */
export interface InteractionEvent {
  type: "interaction";
  interactionId: string;
  /** 互动类型：11=消息按钮点击，12=快捷菜单点击。 */
  interactionType: number;
  scene?: string | undefined;
  chatType?: number | undefined;
  /** 群聊场景的群 OpenID。 */
  groupId?: string | undefined;
  /** 点击者：群聊为 group_member_openid，单聊为 user_openid。 */
  userId?: string | undefined;
  buttonId?: string | undefined;
  buttonData?: string | undefined;
  messageId?: string | undefined;
}

export type QQEvent =
  | GroupMessageEvent
  | PrivateMessageEvent
  | JoinRequestEvent
  | AdminCommandEvent
  | InteractionEvent;

/** 互动事件处理器（例如 `/testmenu` 的回调翻页）。 */
export interface InteractionHandler {
  handle(event: InteractionEvent): Promise<{ handled: boolean; detail: string }>;
}
