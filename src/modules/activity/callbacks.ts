import type { CallbackDefinition } from "../../bot/botModule.js";
import { escapeCardText } from "../../bot/cardTemplate.js";
import type { CardResult } from "../../bot/commandKit.js";
import { toggledList, withPage } from "../../bot/manualCommands.js";
import { isEnabled, type ActivityRequest, type EnabledContext } from "./activityAccess.js";
import {
  bindInstructionCard,
  bindingsCard,
  unbindFromCard,
} from "./activityBindingCommands.js";
import {
  activityConfigCard,
  activityInfoCard,
  activityListCard,
  activityManageCard,
  activityPreviewCard,
} from "./activityCardCommands.js";
import { ruleField, type RuleKind } from "./activityCore.js";
import {
  cancelActivity,
  closeActivity,
  copyActivity,
  publishActivity,
  releaseSlot,
  resendActivityCard,
} from "./activityLifecycleCommands.js";
import { activityDeniedCard, activityHelpButton, renderResult } from "./activityReplies.js";
import { exportSignups, sendStatsImage, signupsCard } from "./activityReportCommands.js";
import { setFromCard, toggleRuleCard } from "./activitySettingCommands.js";
import { shareActivity } from "./activityShare.js";
import {
  answerQuestion,
  joinActivity,
  quitActivity,
  toCallbackResult,
} from "./activitySignupCommands.js";
import { subscribeCard } from "./activitySubscriptionCommands.js";
import type { ActivityContext } from "./context.js";

/**
 * 按钮回调（`cb:activity:<action>[:args]`）。
 *
 * 除列表页与订阅外，第一个参数都是活动短码。每个处理函数都会**重新做权限校验**，
 * 不能信按钮（见 docs/CARD-STANDARD.md §5）。
 */

interface CallbackInput {
  request: ActivityRequest;
  /** 用户点击所在的群；私聊为 undefined。 */
  groupId: string | undefined;
  userId: string;
  args: readonly string[];
}

type CallbackAction = (
  ctx: EnabledContext,
  input: CallbackInput,
) => CardResult | undefined | Promise<CardResult | undefined>;

const toggleRule =
  (kind: RuleKind): CallbackAction =>
  (ctx, { request, args }) =>
    toggleRuleCard(ctx, request, {
      kind,
      mode: args[1] === "deny" ? "deny" : "allow",
      page: parsePage(args[2]),
      option: args[3],
    });

const ACTIONS = new Map<string, CallbackAction>([
  // 任意成员
  [
    "join",
    async (ctx, { groupId, userId, args }) =>
      toCallbackResult(await joinActivity(ctx, { groupId, userId, code: args[0] ?? "" })),
  ],
  // 附加问题：`answer:<短码>:<题目指纹>:<题号>:<选项下标 | skip>`
  [
    "answer",
    async (ctx, { groupId, userId, args }) => {
      const [code, version, index = "", option = ""] = args;
      const position = Number(index);
      const options = ctx.activity.findByCode(code ?? "")?.questions?.[position]?.options;
      return toCallbackResult(
        await answerQuestion(
          ctx,
          { groupId, userId, code },
          {
            version: version ?? "",
            index: position,
            answer: option === "skip" ? "" : (options?.[Number(option)] ?? ""),
          },
        ),
      );
    },
  ],
  [
    "quit",
    async (ctx, { groupId, userId, args }) =>
      toCallbackResult(await quitActivity(ctx, { groupId, userId, code: args[0] ?? "" })),
  ],
  ["info", (ctx, { request }) => activityInfoCard(ctx, request)],
  [
    "page",
    (ctx, { groupId, userId, args }) =>
      activityListCard(ctx, args[0] ?? groupId ?? "", userId, parsePage(args[1])),
  ],
  [
    "subscribe",
    (ctx, { groupId, userId, args }) =>
      subscribeCard(ctx, {
        userId,
        replyGroupId: groupId,
        target: args[0],
        enabled: args[1] === "on" ? true : args[1] === "off" ? false : undefined,
      }),
  ],
  // 管理者：查看
  ["manage", (ctx, { request }) => activityManageCard(ctx, request)],
  ["config", (ctx, { request }) => activityConfigCard(ctx, request)],
  ["preview", (ctx, { request }) => activityPreviewCard(ctx, request)],
  [
    "signups",
    (ctx, { request, args }) =>
      signupsCard(ctx, request, { page: parsePage(args[1]), full: args[2] === "full" }),
  ],
  ["stats", (ctx, { request }) => sendStatsImage(ctx, request)],
  ["export", (ctx, { request }) => exportSignups(ctx, request)],
  // 管理者：修改
  ["set", (ctx, { request, args }) => setFromCard(ctx, request, args[1], args[2])],
  ["college", toggleRule("college")],
  ["year", toggleRule("year")],
  [
    "bindings",
    (ctx, { request, args }) => bindingsCard(ctx, request, parsePage(args[1])),
  ],
  ["bind", (ctx, { request }) => bindInstructionCard(ctx, request)],
  [
    "unbind",
    (ctx, { request, args }) =>
      unbindFromCard(ctx, request, args[1], parsePage(args[2])),
  ],
  // 管理者：起停与名额
  ["open", (ctx, { request }) => publishActivity(ctx, request)],
  [
    "status",
    (ctx, { request, args }) =>
      args[1] === "open" ? publishActivity(ctx, request) : closeActivity(ctx, request),
  ],
  ["cancel", (ctx, { request }) => cancelActivity(ctx, request)],
  ["release", (ctx, { request }) => releaseSlot(ctx, request)],
  ["copy", (ctx, { request }) => copyActivity(ctx, request)],
  ["share", (ctx, { request }) => shareActivity(ctx, request)],
  ["resend", (ctx, { request }) => resendActivityCard(ctx, request)],
]);

/**
 * 处理一个活动回调。
 *
 * 返回 `undefined` 表示「不产生消息」（§B4 群内静默：结果已经私信出去）。
 */
export async function activityCallbackCard(
  ctx: ActivityContext,
  action: string,
  args: readonly string[],
  userId: string,
  groupId?: string,
): Promise<CardResult | undefined> {
  if (!isEnabled(ctx)) {
    return activityDeniedCard("活动模块未启用。");
  }
  const handle = ACTIONS.get(action);
  if (!handle) {
    return renderResult(
      {
        title: "活动操作",
        lines: [
          `无法识别的按钮操作：${escapeCardText(action) || "（空）"}`,
          "请重新打开活动卡片后操作。",
        ],
        rows: [[activityHelpButton()]],
      },
      false,
    );
  }
  const request = { userId, code: args[0], replyGroupId: groupId };
  return handle(ctx, { request, groupId, userId, args });
}

function parsePage(raw: string | undefined): number {
  return Number.parseInt(raw ?? "1", 10) || 1;
}

/** 参数只有活动短码、动作名和指令相同的按钮。 */
const SAME_NAME_ACTIONS = new Set([
  "manage",
  "config",
  "preview",
  "stats",
  "export",
  "open",
  "cancel",
  "release",
  "copy",
  "share",
  "resend",
]);

/**
 * 按钮的等价指令（ADR-0116）。
 *
 * 报名、取消报名、详情、订阅是成员点的，私信里也保持回调：指令要先绑定 QQ 号，按钮不用。
 */
function activityManualCommand(
  ctx: ActivityContext,
  action: string,
  args: readonly string[],
  groupId: string | undefined,
): string | undefined {
  const [code = "", second = "", third = "", fourth] = args;
  if (SAME_NAME_ACTIONS.has(action)) {
    return `/activity ${action} ${code}`;
  }
  switch (action) {
    case "page":
      return code === groupId ? withPage("/activity list", second) : undefined;
    case "signups":
      return `${withPage(`/activity signups ${code}`, second)}${third === "full" ? " full" : ""}`;
    case "status":
      return `/activity ${second} ${code}`;
    case "set":
      return `/activity set ${code} ${second} ${third}`;
    case "unbind":
      return `/activity unbind ${code} ${ctx.helpers.displayGroup(second)}`;
    case "college":
    case "year": {
      const activity = ctx.activity?.findByCode(code);
      // 不带取值的是打开子卡、翻页
      if (!activity || fourth === undefined) {
        return undefined;
      }
      const field = ruleField(action, second === "deny" ? "deny" : "allow");
      const value =
        fourth === "clear" ? "clear" : toggledList(activity[field], fourth);
      return `/activity set ${code} ${field} ${value}`;
    }
    default:
      return undefined;
  }
}

export const activityCallbacks = (ctx: ActivityContext): CallbackDefinition[] => [
  {
    namespace: "activity",
    health: "activity",
    manualCommand: (action, args, groupId) =>
      activityManualCommand(ctx, action, args, groupId),
    render: async ({ action, args, userId, groupId }) =>
      (await activityCallbackCard(ctx, action, args, userId, groupId))?.rich,
  },
];
