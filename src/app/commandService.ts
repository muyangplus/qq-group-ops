import type { BotModule } from "../bot/botModule.js";
import type { CallbackDecider, CallbackRenderer } from "../bot/callbackRouter.js";
import {
  cardify,
  mention,
  renderNotice,
  type CardResult,
  type CommandResult,
} from "../bot/commandKit.js";
import { CommandRouter } from "../bot/commandRouter.js";
import type { ManualCommandResolver } from "../bot/manualCommands.js";
import type { RichMessage, RichMessageSender } from "../bot/richMessages.js";
import { activityListCard } from "../modules/activity/activityCardCommands.js";
import type {
  ActivityExportLike,
  ActivityStatsLike,
} from "../modules/activity/activityCards.js";
import { answerPrivateQuestion } from "../modules/faq/faqCards.js";
import {
  mainMenu,
  unknownCommandResult,
} from "../modules/guide/menuCommands.js";
import {
  displayGroup,
  displayRequest,
  displayUser,
  displayUsers,
} from "../modules/identity/displayHelpers.js";
import { DEFAULT_GROUP_ID } from "../modules/rules/groupConfigCore.js";
import {
  resolveRequestId,
  resolveTargetGroupId,
  resolveUserId,
} from "../modules/identity/targetResolvers.js";
import { moduleUnavailableCard } from "../modules/ops/healthCommands.js";
import type { MemberRoster } from "../modules/profile/memberRoster.js";
import type { AppContext } from "./appContext.js";
import { createModules } from "./modules.js";

type RequiredServices =
  | "permissions"
  | "joinAudit"
  | "configStore"
  | "joinApproval"
  | "joinSync"
  | "auditLog";

/**
 * 装配指令层需要的服务。
 *
 * 除了核心几项，其余都可以缺省：缺省时对应指令会明确回「未启用」，
 * 所以单测只需要给它关心的那几个服务。
 */
export type CommandServiceOptions = Pick<AppContext, RequiredServices> &
  Partial<Omit<AppContext, RequiredServices | "helpers" | "activityMenu">> & {
    /** 班级库（活动学院 / 年级限制按钮）。 */
    activityRoster?: MemberRoster | undefined;
    /** 活动统计图片服务。 */
    activityStats?: ActivityStatsLike | undefined;
    /** 活动名单 CSV 导出服务。 */
    activityExport?: ActivityExportLike | undefined;
    /** 活动卡片发送器；缺省复用 `richMessages`，再缺省用通知服务的发送器。 */
    cardSender?: RichMessageSender | undefined;
  };

/** 指令层装配：把服务组装成模块上下文，建出全部模块与路由。不含业务逻辑。 */
export class CommandService {
  /** 传给各模块的依赖集合。 */
  public readonly context: AppContext;

  public readonly modules: readonly BotModule[];

  private readonly router: CommandRouter;

  private roster: MemberRoster | undefined;

  private stats: ActivityStatsLike | undefined;

  private exporter: ActivityExportLike | undefined;

  public constructor(private readonly options: CommandServiceOptions) {
    this.roster = options.activityRoster;
    this.stats = options.activityStats;
    this.exporter = options.activityExport;
    this.context = this.createContext();
    this.modules = createModules(this.context);
    this.router = new CommandRouter({
      modules: this.modules,
      health: options.health,
      bindings: options.identityMap,
      unavailable: (userId, key) =>
        moduleUnavailableCard(this.context, userId, key),
      unknown: (groupId, userId, command) =>
        unknownCommandResult(this.context, groupId, userId, command),
    });
  }

  /** 执行一条指令文本。 */
  public handle(
    groupId: string | undefined,
    userId: string,
    text: string,
  ): Promise<CommandResult> {
    return this.router.handle(groupId, userId, text);
  }

  /** 全部按钮回调，外加「运行固定指令」（`cb:cmd:run:/myperm`）。 */
  public callbackRenderers(): Map<string, CallbackRenderer> {
    const renderers = this.router.callbackRenderers();
    // 与手输指令走同一条路：绑定检查、功能闸门、权限与审计完全一致
    renderers.set("cmd", async (parsed, event) => {
      const command = parsed.args.join(":").trim();
      if (!event.userId || !command.startsWith("/")) {
        return undefined;
      }
      return (await this.handle(event.groupId, event.userId, command)).rich;
    });
    return renderers;
  }

  /** 回调按钮的等价指令（`cb:cmd:run:…` 本来就是一条指令）。 */
  public manualCommands(): ManualCommandResolver {
    const resolve = this.router.manualCommands();
    return (parsed, groupId) =>
      parsed.namespace === "cmd"
        ? parsed.args.join(":")
        : resolve(parsed, groupId);
  }

  /** 私信里不是指令的话：有匹配的常见问答就回答，没有返回 `undefined`。 */
  public answerPrivate(text: string): RichMessage | undefined {
    const { health } = this.options;
    return health && !health.isAvailable("faq")
      ? undefined
      : answerPrivateQuestion(this.context, text);
  }

  /** 按结果回应点击的按钮回调（如投票）。 */
  public callbackDeciders(): Map<string, CallbackDecider> {
    return this.router.callbackDeciders();
  }

  /** 主菜单（首次私信推送用）。 */
  public mainMenu(groupId: string | undefined, userId: string): RichMessage {
    return mainMenu(this.context, groupId, userId);
  }

  /** 班级库在 `runtime.load()` 里才加载完成，因此构造后再注入。 */
  public setActivityRoster(roster: MemberRoster | undefined): void {
    this.roster = roster;
  }

  /**
   * 后接线：装配活动的统计图片 / CSV 导出服务。
   *
   * 要**同时**同步给 `ActivityCardService`：按钮由它按能力做条件渲染，
   * 只改这里会出现「有实现没入口」。
   */
  public setActivityExtras(extras: {
    stats?: ActivityStatsLike | undefined;
    exportService?: ActivityExportLike | undefined;
  }): void {
    this.stats = extras.stats ?? this.stats;
    this.exporter = extras.exportService ?? this.exporter;
    this.options.activityCards?.setActivityExtras(extras);
  }

  /** 机器人知道的全部群（与管理后台的群列表同一口径，外加有待审批申请的群）。 */
  private knownGroups(): string[] {
    const { permissions, identityMap, configStore, joinAudit } = this.options;
    const groups = new Set([
      ...permissions.listGrantedGroups(),
      ...(identityMap?.listGroups() ?? []).map((group) => group.officialId),
      ...configStore.listOverrideSummaries().map((row) => row.groupId),
      ...joinAudit.listPending().map((request) => request.groupId),
    ]);
    groups.delete(DEFAULT_GROUP_ID);
    return [...groups].sort();
  }

  private cardSender(): RichMessageSender | undefined {
    const { cardSender, richMessages, notifications } = this.options;
    return cardSender ?? richMessages ?? notifications?.richMessageSender;
  }

  private createContext(): AppContext {
    const { options } = this;
    const lookup = {
      identityMap: options.identityMap,
      display: options.display,
    };
    const helpers: AppContext["helpers"] = {
      cardify,
      renderNotice,
      mention,
      displayUser: (userId) => displayUser(lookup, userId),
      displayGroup: (groupId) => displayGroup(lookup, groupId),
      displayRequest: (requestId) => displayRequest(lookup, requestId),
      displayUsers: (ids) => displayUsers(lookup, ids),
      groupLabel: (groupId) => displayGroup(lookup, groupId),
      manageableGroups: (userId, level) =>
        this.knownGroups().filter((groupId) =>
          options.permissions.meetsInGroup(userId, groupId, level),
        ),
      resolveTargetGroupId: (groupId, raw) =>
        resolveTargetGroupId(lookup, groupId, raw),
      resolveUserId: (raw) => resolveUserId(lookup, raw),
      resolveRequestId: (raw) => resolveRequestId(lookup, raw),
      sendPrivateCard: (userId, card) => this.sendPrivateCard(userId, card),
      privateOnly: (groupId, userId, card) =>
        this.privateOnly(groupId, userId, card),
      cardSender: () => this.cardSender(),
      roster: () => this.roster,
      statsService: () => this.stats,
      exportService: () => this.exporter,
      fallbackSubscriptions: new Set<string>(),
    };
    // 缺省的服务读出来就是 `undefined`，与各 `XxxContext` 的声明一致
    return {
      ...options,
      helpers,
      activityMenu: (groupId, userId) =>
        activityListCard(this.context, groupId, userId, 1).rich,
    } as AppContext;
  }

  private async sendPrivateCard(
    userId: string,
    card: RichMessage,
  ): Promise<{ ok: boolean; detail: string }> {
    if (this.options.notifications) {
      return this.options.notifications.sendPrivateCard(userId, card);
    }
    const sender = this.cardSender();
    if (!sender) {
      return { ok: false, detail: "发送通道未启用" };
    }
    const result = await sender.sendToUser(userId, card);
    return { ok: result.ok, detail: result.detail };
  }

  private async privateOnly(
    groupId: string | undefined,
    userId: string,
    card: CardResult,
  ): Promise<CommandResult> {
    if (groupId === undefined) {
      return card;
    }
    const sent = await this.sendPrivateCard(userId, card.rich);
    if (sent.ok) {
      return {
        ok: card.ok,
        text: "结果已私信发送。",
        rich: { markdown: "结果已私信发送。", text: "结果已私信发送。" },
        silent: true,
      };
    }
    return {
      ok: false,
      text: `${mention(groupId, userId)}私信发送失败（${sent.detail}），请先私聊机器人再试。`,
    };
  }
}
