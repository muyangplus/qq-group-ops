import type { InteractionEvent } from "../kernel/events.js";
import type { ModuleKey } from "../kernel/health.js";
import type { ParsedCallback } from "./callbackData.js";
import type { CommandResult } from "./commandKit.js";
import type { RichMessage } from "./richMessages.js";

/**
 * 功能模块契约。
 *
 * 一个功能（活动 / 群规则 / 处罚 …）的**指令与按钮回调都由模块自己声明**，
 * `app/modules.ts` 只负责把模块列出来。新增一条指令只改它所属的模块目录，
 * 不再需要同时改分发 switch、门面类、回调表、标题表和闸门表。
 */
export interface BotModule {
  readonly name: string;
  readonly commands?: readonly CommandDefinition[];
  readonly callbacks?: readonly CallbackDefinition[];
}

export interface CommandRequest {
  /** 归一化后的指令名（去掉 `/`、转小写），可能是别名。 */
  command: string;
  /** 所在群；私信时为 `undefined`。 */
  groupId: string | undefined;
  userId: string;
  /** 按空白切开的整条指令，`parts[0]` 是指令本身。 */
  parts: readonly string[];
}

/**
 * 执行指令前要求的绑定：
 * - `none`：不要求（帮助、绑定、菜单、申诉）；
 * - `user`：只要求发起人绑定 QQ 号（个人资料）；
 * - `group`：发起人与所在群都要绑定（缺省）。
 */
export type BindingRequirement = "none" | "user" | "group";

export interface CommandDefinition {
  /** 指令名与别名（小写、不带 `/`），第一个是主名。 */
  readonly names: readonly [string, ...string[]];
  /** 处理函数没有自带卡片时，兜底卡片用的标题。 */
  readonly title?: string;
  /**
   * 依赖的功能域：它加载失败时拒绝执行。
   *
   * 诊断与恢复入口（帮助 / 状态 / 重启 …）**不要填**：模块全挂了也得能用。
   */
  readonly health?: ModuleKey;
  readonly binding?: BindingRequirement;
  handle(request: CommandRequest): CommandResult | Promise<CommandResult>;
}

export interface CallbackRequest {
  action: string;
  args: readonly string[];
  groupId: string | undefined;
  userId: string;
  parsed: ParsedCallback;
  event: InteractionEvent;
}

export interface CallbackDefinition {
  /** `cb:<namespace>:<action>[:args]` 里的命名空间，全局唯一。 */
  readonly namespace: string;
  readonly health?: ModuleKey;
  /**
   * 渲染要发送的新卡片；返回 `undefined` 表示不产生消息。
   *
   * **必须自己重新校验权限**：按钮数据不可信。
   */
  render(request: CallbackRequest): Promise<RichMessage | undefined>;
}
