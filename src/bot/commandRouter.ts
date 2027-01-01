import type { HealthRegistry, ModuleKey } from "../kernel/health.js";
import { getLogger } from "../kernel/logger.js";
import type { BotModule, CommandDefinition } from "./botModule.js";
import type { CallbackDecider, CallbackRenderer } from "./callbackRouter.js";
import { ensureCard, type CommandResult } from "./commandKit.js";
import type { ManualCommandResolver } from "./manualCommands.js";
import type { RichMessage } from "./richMessages.js";

const log = getLogger("command-router");

export interface CommandRouterOptions {
  modules: readonly BotModule[];
  /** 模块健康；缺省时不做闸门判断。 */
  health?: HealthRegistry | undefined;
  /** 绑定关系查询；缺省时视为全部已绑定。 */
  bindings?:
    | {
        getQq(userId: string): string | undefined;
        getGroupNumber(groupId: string): string | undefined;
      }
    | undefined;
  /** 功能域不可用时的拒绝卡。 */
  unavailable(
    userId: string,
    key: ModuleKey,
  ): CommandResult & { rich: RichMessage };
  /** 未知指令的回复。 */
  unknown(
    groupId: string | undefined,
    userId: string,
    command: string,
  ): CommandResult;
}

/**
 * 指令与回调的统一入口：查表 → 功能闸门 → 绑定检查 → 执行 → 卡片兜底。
 *
 * 指令表、别名、标题、闸门全部来自各模块的声明；重名在构造时直接报错。
 */
export class CommandRouter {
  private readonly commands = new Map<string, CommandDefinition>();

  public constructor(private readonly options: CommandRouterOptions) {
    for (const module of options.modules) {
      for (const definition of module.commands ?? []) {
        for (const name of definition.names) {
          if (this.commands.has(name)) {
            throw new Error(`指令重复注册：/${name}（模块 ${module.name}）`);
          }
          this.commands.set(name, definition);
        }
      }
    }
  }

  /** 已注册的全部指令名（含别名）。 */
  public names(): string[] {
    return [...this.commands.keys()];
  }

  public async handle(
    groupId: string | undefined,
    userId: string,
    text: string,
  ): Promise<CommandResult> {
    const tokens = text
      .trim()
      .split(/\s+/u)
      .filter((part) => part.length > 0);
    // 空内容（群里 @机器人 不带参数）等价于打开主菜单
    const parts = tokens.length > 0 ? tokens : ["menu"];
    const command = parts[0]!.replace(/^\//u, "").toLowerCase();
    log.debug("command", { groupId, userId, command });

    const definition = this.commands.get(command);
    const blocked = this.blockedModule(definition?.health);
    if (blocked) {
      log.warn("command blocked: module unavailable", {
        command,
        module: blocked,
      });
      return this.options.unavailable(userId, blocked);
    }

    const missing = this.missingBinding(definition, groupId, userId);
    if (missing) {
      log.warn("binding required", { groupId, userId, command });
      return missing;
    }

    const result = definition
      ? await definition.handle({ command, groupId, userId, parts })
      : this.options.unknown(groupId, userId, parts[0]!);
    return ensureCard(definition?.title, result, groupId);
  }

  /** 回调表：命名空间 → renderer（已带功能闸门），交给 `CallbackRouter`。 */
  public callbackRenderers(): Map<string, CallbackRenderer> {
    const renderers = new Map<string, CallbackRenderer>();
    const deciders = this.callbackDeciders();
    for (const module of this.options.modules) {
      for (const definition of module.callbacks ?? []) {
        if (!("render" in definition)) {
          continue;
        }
        const { namespace } = definition;
        if (renderers.has(namespace) || deciders.has(namespace)) {
          throw new Error(
            `回调命名空间重复注册：${namespace}（模块 ${module.name}）`,
          );
        }
        renderers.set(namespace, async (parsed, event) => {
          const userId = event.userId;
          if (!userId) {
            return undefined;
          }
          const blocked = this.blockedModule(definition.health);
          if (blocked) {
            log.warn("callback blocked: module unavailable", {
              namespace,
              module: blocked,
            });
            return this.options.unavailable(userId, blocked).rich;
          }
          return definition.render({
            action: parsed.action,
            args: parsed.args,
            groupId: event.groupId,
            userId,
            parsed,
            event,
          });
        });
      }
    }
    return renderers;
  }

  /** 按结果回应点击的回调（已带功能闸门）；这类回调不可用时只回「操作失败」。 */
  public callbackDeciders(): Map<string, CallbackDecider> {
    const deciders = new Map<string, CallbackDecider>();
    for (const module of this.options.modules) {
      for (const definition of module.callbacks ?? []) {
        if (!("decide" in definition)) {
          continue;
        }
        const { namespace } = definition;
        if (deciders.has(namespace)) {
          throw new Error(
            `回调命名空间重复注册：${namespace}（模块 ${module.name}）`,
          );
        }
        deciders.set(namespace, async (parsed, event) => {
          const { userId } = event;
          if (!userId || this.blockedModule(definition.health)) {
            return { code: 1 };
          }
          return definition.decide({
            action: parsed.action,
            args: parsed.args,
            groupId: event.groupId,
            userId,
            parsed,
            event,
          });
        });
      }
    }
    return deciders;
  }

  /** 回调的等价指令，交给 `RichMessageSender` 在发送前替换按钮。 */
  public manualCommands(): ManualCommandResolver {
    const definitions = new Map(
      this.options.modules
        .flatMap((module) => module.callbacks ?? [])
        .map((definition) => [definition.namespace, definition]),
    );
    return ({ namespace, action, args }, groupId) =>
      definitions.get(namespace)?.manualCommand?.(action, args, groupId);
  }

  private blockedModule(key: ModuleKey | undefined): ModuleKey | undefined {
    const { health } = this.options;
    return key !== undefined && health && !health.isAvailable(key)
      ? key
      : undefined;
  }

  private missingBinding(
    definition: CommandDefinition | undefined,
    groupId: string | undefined,
    userId: string,
  ): CommandResult | undefined {
    const { bindings } = this.options;
    const binding = definition?.binding ?? "group";
    if (!bindings || binding === "none") {
      return undefined;
    }
    if (!bindings.getQq(userId)) {
      return { ok: false, text: "请先绑定 QQ 号：/bind qq <QQ号>" };
    }
    if (binding === "group" && groupId && !bindings.getGroupNumber(groupId)) {
      return { ok: false, text: "请先绑定本群：/bind group <群号>" };
    }
    return undefined;
  }
}
