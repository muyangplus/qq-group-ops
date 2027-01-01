/**
 * 机器人在群里的权限变化（官方四个事件）→ 给人看的说明。
 *
 * `restored`：这次是恢复而不是失去，卡片只说一句，不用给处理办法。
 */
export interface BotAccessChange {
  title: string;
  lines: string[];
  restored: boolean;
}

/** 官方的管理员权限项 → 少了它做不成的事。 */
const PERMISSION_LABELS: Readonly<Record<string, string>> = {
  remove_member: "移出成员",
  recall_others_message: "撤回他人的消息",
  at_all_members: "@全体成员",
};

/** 认不出内容（官方改了字段、前后没变化）时返回 `undefined`，由调用方原样转告。 */
export function describeBotAccessChange(
  eventType: string,
  data: Record<string, unknown>,
): BotAccessChange | undefined {
  switch (eventType) {
    case "GROUP_MEMBER_ROLE_CHANGE":
      return describeRole(data);
    case "GROUP_BOT_PERMISSION_CHANGE":
      return describePermissions(data);
    case "GROUP_BOT_RECV_SCOPE_CHANGE":
      return describeReceiveScope(data);
    case "GROUP_BOT_PROACTIVE_MSG_CHANGE":
      return describeProactive(data);
    default:
      return undefined;
  }
}

/** 接收范围事件里的新设置：是不是「接收所有消息」；别的事件返回 `undefined`。 */
export function receivesAllMessages(
  eventType: string,
  data: Record<string, unknown>,
): boolean | undefined {
  return eventType === "GROUP_BOT_RECV_SCOPE_CHANGE" &&
    typeof data.recv_msg_setting === "string"
    ? data.recv_msg_setting === "all"
    : undefined;
}

function isManager(role: unknown): boolean {
  return role === "admin" || role === "owner";
}

function describeRole(data: Record<string, unknown>): BotAccessChange | undefined {
  const { member_role: role, previous_member_role: previous } = data;
  if (typeof role !== "string" || isManager(role) === isManager(previous)) {
    return undefined;
  }
  if (!isManager(role)) {
    return {
      title: "机器人不再是群管理员",
      lines: [
        "撤回消息、禁言、移出成员和审批入群当前均会失败。",
        "**恢复方法**：请群主在群设置中把机器人重新设为管理员。",
      ],
      restored: false,
    };
  }
  const missing = permissionNames(data.admin_permissions, "group_authorized", false);
  return {
    title: "机器人已是群管理员",
    lines:
      missing.length > 0
        ? [
            `尚未授予的权限：${missing.join("、")}。`,
            "**开启方法**：请群主在机器人的管理员权限里打开。",
          ]
        : ["撤回、禁言、移出成员、审批入群现已可用。"],
    restored: missing.length === 0,
  };
}

function describePermissions(
  data: Record<string, unknown>,
): BotAccessChange | undefined {
  const lost = permissionNames(data.changes, "enabled", false);
  const gained = permissionNames(data.changes, "enabled", true);
  if (lost.length === 0 && gained.length === 0) {
    return undefined;
  }
  const gainedLine = `当前可用：${gained.join("、")}。`;
  if (lost.length === 0) {
    return { title: "机器人权限已开启", lines: [gainedLine], restored: true };
  }
  return {
    title: "机器人权限被关闭",
    lines: [
      `当前不可用：${lost.join("、")}。`,
      ...(gained.length > 0 ? [gainedLine] : []),
      "**恢复方法**：请群主在机器人的管理员权限里重新打开。",
    ],
    restored: false,
  };
}

function describeReceiveScope(
  data: Record<string, unknown>,
): BotAccessChange | undefined {
  const { recv_msg_setting: scope, previous_recv_msg_setting: previous } = data;
  if (typeof scope !== "string" || (scope === "all") === (previous === "all")) {
    return undefined;
  }
  return scope === "all"
    ? {
        title: "机器人已可接收所有消息",
        lines: ["关键词等消息审核对全部发言生效。"],
        restored: true,
      }
    : {
        title: "机器人无法接收所有消息",
        lines: [
          "当前仅能接收 @ 机器人的消息，关键词等消息审核对其他发言不生效。",
          "**恢复方法**：请群管理员在群内的机器人设置中打开「接收所有消息」。",
        ],
        restored: false,
      };
}

function describeProactive(
  data: Record<string, unknown>,
): BotAccessChange | undefined {
  const { allow_proactive_msg: allowed, previous_allow_proactive_msg: previous } =
    data;
  if (typeof allowed !== "boolean" || allowed === previous) {
    return undefined;
  }
  return allowed
    ? {
        title: "机器人已可主动发送消息",
        lines: ["定时发言、活动通知和迎新消息可发送到群。"],
        restored: true,
      }
    : {
        title: "机器人无法主动发送消息",
        lines: [
          "定时发言、活动通知和迎新消息无法发送到群。",
          "**恢复方法**：请群管理员在群内的机器人设置中允许主动发送消息。",
        ],
        restored: false,
      };
}

/** 权限项列表里 `flag` 等于 `wanted` 的那些；不认识的项显示官方原名。 */
function permissionNames(
  items: unknown,
  flag: "enabled" | "group_authorized",
  wanted: boolean,
): string[] {
  if (!Array.isArray(items)) {
    return [];
  }
  return items.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) {
      return [];
    }
    const record = item as Record<string, unknown>;
    return record[flag] === wanted && typeof record.permission === "string"
      ? [PERMISSION_LABELS[record.permission] ?? record.permission]
      : [];
  });
}
