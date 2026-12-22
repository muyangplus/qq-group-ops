import type { GroupLevel } from "../kernel/enums.js";
import type { CardButton } from "./cardTemplate.js";
import type { CardResult, CommandResult } from "./commandKit.js";
import type { RichMessage } from "./richMessages.js";

/**
 * 指令层共享小工具：展示名、目标群解析、卡片包装。
 *
 * 模块只依赖这里的函数签名，不关心它们由谁实现（实现在 `app/commandHelpers.ts`）。
 */
export interface CommandHelpers {
  /** 用统一标题/按钮包装已有指令结果（纯文本降级与旧输出等价）。 */
  cardify(
    title: string,
    result: CommandResult,
    rows: readonly (readonly CardButton[])[],
    footer?: readonly string[],
  ): CardResult;
  /** 把 handler 的 notice（可含首行 @）转成卡片正文行。 */
  renderNotice(notice: string | undefined): string[];
  /** 群内回复的 @ 提及（首行单独一行）；私聊返回空串。 */
  mention(replyGroupId: string | undefined, userId: string): string;
  /** 展示名：已绑定显示 QQ号 / 群号，未绑定显示短码。 */
  displayUser(officialId: string): string;
  displayGroup(groupId: string): string;
  displayRequest(requestId: string): string;
  /** 多个用户的展示名列表（用 `、` 连接，用于权限列表等）。 */
  displayUsers(ids: readonly string[]): string;
  /** 展示用群标签（与 displayGroup 同源，便于个别卡片使用）。 */
  groupLabel(groupId: string): string;
  /**
   * 该用户达到某档位的全部群（私信里没写群号时用）。
   *
   * 来源：有授权的群 + 绑过群号的群 + 单独配过规则的群 + 有待审批申请的群。
   */
  manageableGroups(userId: string, level: GroupLevel): string[];
  /** 解析目标群：群号 / #群短码 / 内部 id。 */
  resolveTargetGroupId(
    groupId: string | undefined,
    raw: string | undefined,
  ): string | undefined;
  /** 解析目标用户：#用户短码 / QQ号 / 内部 id。 */
  resolveUserId(raw: string | undefined): string | undefined;
  /** 解析入群申请：#短码 / 完整 join_request_id。 */
  resolveRequestId(raw: string | undefined): string | undefined;
  /** 私信发一张卡片。 */
  sendPrivateCard(
    userId: string,
    card: RichMessage,
  ): Promise<{ ok: boolean; detail: string }>;
  /**
   * 结果**只走私信**（隐私口径）：群里触发时私信成功则群里静默，
   * 只有私信失败才回一条 @发起人的提示；私聊里原地回复。
   */
  privateOnly(
    groupId: string | undefined,
    userId: string,
    card: CardResult,
  ): Promise<CommandResult>;
}
