import type { SharedCard } from "../../kernel/models.js";

/** 群消息正文之外的内容：分享卡片，以及合并转发里带进来的文字和卡片。 */

/** 官方 `message_type`：并列消息、合并转发的聊天记录。引用（103）是别人的话，不看。 */
const NESTED_MESSAGE_TYPES: ReadonlySet<unknown> = new Set([101, 102]);
const MAX_DEPTH = 5;
/** 一条消息最多看多少个嵌套节点，防止超长聊天记录拖慢处理。 */
const MAX_NODES = 200;

export interface GroupMessageExtras {
  readonly cards: readonly SharedCard[];
  readonly forwardedTexts: readonly string[];
}

export function readGroupMessageExtras(
  data: Record<string, unknown>,
): GroupMessageExtras {
  const cards: SharedCard[] = [];
  const forwardedTexts: string[] = [];
  let nodes = 0;
  const visit = (node: Record<string, unknown>, depth: number): void => {
    nodes += 1;
    const card = readCard(node.ark_data);
    if (card) {
      cards.push(card);
    }
    if (depth > 0 && typeof node.content === "string" && node.content.trim()) {
      forwardedTexts.push(node.content);
    }
    if (depth >= MAX_DEPTH || !NESTED_MESSAGE_TYPES.has(node.message_type)) {
      return;
    }
    const children: readonly unknown[] = Array.isArray(node.msg_elements)
      ? node.msg_elements
      : [];
    for (const child of children) {
      if (nodes >= MAX_NODES) {
        return;
      }
      if (isRecord(child)) {
        visit(child, depth + 1);
      }
    }
  };
  visit(data, 0);
  return { cards, forwardedTexts };
}

function readCard(value: unknown): SharedCard | undefined {
  if (!isRecord(value) || typeof value.ark_type !== "string" || !value.ark_type) {
    return undefined;
  }
  const url = isRecord(value.fields) ? value.fields.jump_url : undefined;
  return {
    type: value.ark_type,
    ...(typeof url === "string" && url.trim() ? { url: url.trim() } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
