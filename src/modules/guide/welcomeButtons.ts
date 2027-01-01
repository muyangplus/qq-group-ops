import type { CallbackDefinition } from "../../bot/botModule.js";
import { escapeCardText, renderCard, type CardButton } from "../../bot/cardTemplate.js";
import { actionButton, viewButton } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { GuideContext } from "./context.js";

/** 欢迎卡上的按钮，以及点了以后回什么。 */

export const WELCOME_NAMESPACE = "welcome";

type WelcomeAction = "rules" | "profile" | "activity";

/** 同一个人连点同一个按钮，这么久内只回一次。 */
const USER_COOLDOWN_MS = 10_000;
/** 私信发不出去、改在群里回时，同一个群同一个按钮这么久内只发一次。 */
const GROUP_COOLDOWN_MS = 60_000;

/** 一行按钮；没写群规、没有报名中的活动时，不放对应的按钮。 */
export function welcomeButtonRows(options: {
  hasRules: boolean;
  hasActivity: boolean;
}): CardButton[][] {
  const button = (action: WelcomeAction, label: string): CardButton =>
    viewButton(`welcome-${action}`, label, WELCOME_NAMESPACE, action);
  return [
    [
      ...(options.hasRules ? [button("rules", "查看群规")] : []),
      button("profile", "填写资料"),
      ...(options.hasActivity ? [button("activity", "查看活动")] : []),
    ],
  ];
}

/**
 * 点击后先私信本人，私信成功时群里不出消息；发不出去再在群里回一张不带个人信息的卡片。
 *
 * 谁都能点。群以点击所在的群为准，按钮数据里不带群。
 */
export function welcomeCallbacks(
  ctx: GuideContext,
  now: () => number = Date.now,
): CallbackDefinition {
  const cooldown = new Cooldown(now);
  return {
    namespace: WELCOME_NAMESPACE,
    render: async ({ action, groupId, userId }) => {
      if (
        !groupId ||
        !isWelcomeAction(action) ||
        !cooldown.take(`${groupId}:${action}:${userId}`, USER_COOLDOWN_MS)
      ) {
        return undefined;
      }
      const cards = CARDS[action](ctx, groupId, userId);
      const sent = await ctx.helpers.sendPrivateCard(userId, cards.toUser);
      if (sent.ok || !cooldown.take(`${groupId}:${action}`, GROUP_COOLDOWN_MS)) {
        return undefined;
      }
      return cards.toGroup;
    },
  };
}

interface WelcomeReply {
  toUser: RichMessage;
  toGroup: RichMessage;
}

const CARDS: Record<
  WelcomeAction,
  (ctx: GuideContext, groupId: string, userId: string) => WelcomeReply
> = {
  rules: (ctx, groupId) => {
    const text = ctx.configStore.get(groupId).groupRulesText.trim();
    const card = renderCard({
      title: "群规",
      lines: text
        ? text.split("\n").map((line) => escapeCardText(line, Infinity))
        : ["本群尚未设置群规，如有疑问请联系管理员。"],
    });
    return { toUser: card, toGroup: card };
  },
  activity: (ctx, groupId, userId) => {
    const card = ctx.activityMenu(groupId, userId);
    return { toUser: card, toGroup: card };
  },
  profile: (ctx, _groupId, userId) => {
    const bound = ctx.identityMap?.getQq(userId) !== undefined;
    return {
      toUser: renderCard({
        title: "填写个人资料",
        lines: [
          "资料用于核对身份和活动报名，随时可以用 `/profile clear` 清空。",
          ...(bound
            ? []
            : ["先绑定 QQ号：`/bind qq <QQ号>`，绑定后再填写资料。"]),
          "单条消息填写：`/profile set <学号> <班级> <姓名>`",
          "已填写的可发送 `/profile` 查看。",
        ],
        rows: [
          [
            ...(bound
              ? []
              : [actionButton("bind", "绑定QQ号", "/bind qq ", { fillOnly: true })]),
            actionButton("profile", "填写资料", "/profile set ", { fillOnly: true }),
          ],
        ],
      }),
      toGroup: renderCard({
        title: "填写个人资料",
        lines: [
          "机器人无法向你发送私信。请点击机器人头像，向其发送任意一条消息，然后重新点击「填写资料」。",
          "请仅在私信中填写资料，不要在群内发送。",
        ],
      }),
    };
  },
};

function isWelcomeAction(action: string): action is WelcomeAction {
  return Object.hasOwn(CARDS, action);
}

/** 按键限频，只记在内存里。 */
class Cooldown {
  private readonly until = new Map<string, number>();

  public constructor(private readonly now: () => number) {}

  /** 冷却中返回 `false`；否则开始新一轮冷却。 */
  public take(key: string, durationMs: number): boolean {
    const now = this.now();
    for (const [other, until] of this.until) {
      if (until <= now) {
        this.until.delete(other);
      }
    }
    if (this.until.has(key)) {
      return false;
    }
    this.until.set(key, now + durationMs);
    return true;
  }
}
