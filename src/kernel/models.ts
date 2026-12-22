import type {
  AuditStatus,
  ModerationAction,
  RiskLevel,
} from "./enums.js";

export interface IncomingMessage {
  groupId: string;
  userId: string;
  messageId: string;
  content: string;
  receivedAt: Date;
  /** 官方给的发送时间；断线补发的消息和收到的时间差很多。 */
  sentAt?: Date | undefined;
  /** 群主、QQ 群管理员或其他机器人发的：不查刷屏和广告，也不加重处罚。 */
  fromStaff?: boolean | undefined;
  /** 分享卡片（含合并转发里的）。 */
  cards?: readonly SharedCard[] | undefined;
  /** 合并转发的聊天记录里的文字。 */
  forwardedTexts?: readonly string[] | undefined;
}

export interface SharedCard {
  /** 官方 `ark_type`，如 `tuwen`、`miniapp`、`contact_card`。 */
  type: string;
  /** 点开后跳转的地址。 */
  url?: string;
}

export interface RuleMatch {
  ruleId: string;
  pattern: string;
  action: ModerationAction;
  reason: string;
  risk: RiskLevel;
  /** 只是疑似：关键词前后两头都切在别的词中间，不处罚。 */
  suspect?: boolean;
}

export interface AuditRecord {
  recordId: string;
  groupId: string;
  actorId: string;
  action: string;
  status: AuditStatus;
  reason: string;
  targetUserId?: string;
  createdAt: Date;
}

export function utcNow(): Date {
  return new Date();
}

export function newIncomingMessage(
  groupId: string,
  userId: string,
  messageId: string,
  content: string,
  extras: Pick<
    IncomingMessage,
    "sentAt" | "fromStaff" | "cards" | "forwardedTexts"
  > = {},
): IncomingMessage {
  return {
    groupId,
    userId,
    messageId,
    content,
    receivedAt: utcNow(),
    ...extras,
  };
}
