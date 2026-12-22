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
): IncomingMessage {
  return {
    groupId,
    userId,
    messageId,
    content,
    receivedAt: utcNow(),
  };
}
