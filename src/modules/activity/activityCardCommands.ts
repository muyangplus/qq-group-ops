import { ActivityStatus } from "../../kernel/enums.js";
import { escapeCardText, type CardButton } from "../../bot/cardTemplate.js";
import { cardFromText, viewButton, type CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { Activity } from "./activity.js";
import {
  canManageActivity,
  isEnabled,
  withActivity,
  withManagedActivity,
  type ActivityRequest,
  type EnabledContext,
} from "./activityAccess.js";
import {
  ActivityCardService,
  code as codeOf,
  type ActivityCardInput,
} from "./activityCards.js";
import { formatMonthDayTime, paginate, pagingButtons } from "./activityCardsCore.js";
import {
  activityDeniedCard,
  cardResult,
  mentionLines,
  renderResult,
} from "./activityReplies.js";
import { isSubscribedTo, subscribeToggleButton } from "./activitySubscriptionCommands.js";
import type { ActivityContext } from "./context.js";

/** 只读的活动卡片：列表 / 详情 / 管理 / 配置 / 预览。 */

const LIST_PAGE_SIZE = 3;

/** 列表卡的分组，按展示顺序。 */
const LIST_GROUPS = ["报名中", "草稿", "已结束"] as const;

function listGroupOf(activity: Activity): (typeof LIST_GROUPS)[number] {
  switch (activity.status) {
    case ActivityStatus.Open:
      return "报名中";
    case ActivityStatus.Draft:
      return "草稿";
    default:
      return "已结束";
  }
}

// ------------------------------------------------- 卡片输入

/** 补齐一张活动卡需要的数据（名单 / 候补 / 展示群名 / 查看者权限）。 */
export function activityCardInput(
  ctx: EnabledContext,
  activity: Activity,
  viewerId: string,
): ActivityCardInput {
  const { activityId } = activity;
  return {
    activity,
    registrations: ctx.activity.listRegistrations(activityId),
    waitlist: ctx.activity.listWaitlist(activityId),
    boundGroups: ctx.activity.listBoundGroups(activityId),
    groupLabel: activityGroupLabel(ctx, activity),
    viewerId,
    canManage: canManageActivity(ctx, viewerId, activity),
  };
}

/** 活动群的展示名：优先活动里填的群号。 */
export function activityGroupLabel(ctx: ActivityContext, activity: Activity): string {
  return activity.groupNumber || ctx.helpers.displayGroup(activity.groupId);
}

export function activityCardService(ctx: ActivityContext): ActivityCardService {
  if (ctx.activityCards) {
    return ctx.activityCards;
  }
  // 未装配卡片服务时（极简单测）用最小依赖现建一个，保证活动指令仍是卡片。
  const stats = ctx.helpers.statsService();
  return new ActivityCardService({
    groupLabel: (groupId) => ctx.helpers.displayGroup(groupId),
    profiles: ctx.userProfiles,
    roster: ctx.helpers.roster(),
    // 「统计图片」按钮只在**既能渲染又能发送**时生成，避免出现点了没反应的入口
    stats: stats?.canSend ? stats : undefined,
    exportService: ctx.helpers.exportService(),
    isSubscribed: (groupId, userId) => isSubscribedTo(ctx, groupId, userId),
  });
}

/** 活动成员卡（群内展示 / 预览 / 重发）。 */
export function activityMemberCard(
  ctx: EnabledContext,
  activity: Activity,
  viewerId: string,
): RichMessage {
  return activityCardService(ctx).memberCard(
    activityCardInput(ctx, activity, viewerId),
  );
}

export function configCardOf(
  ctx: EnabledContext,
  activity: Activity,
  viewerId: string,
): RichMessage {
  return activityCardService(ctx).configCard(
    activityCardInput(ctx, activity, viewerId),
  );
}

export function manageCardOf(
  ctx: EnabledContext,
  activity: Activity,
  viewerId: string,
): RichMessage {
  return activityCardService(ctx).manageCard(
    activityCardInput(ctx, activity, viewerId),
  );
}

// ------------------------------------------------- 列表

/**
 * `/activity [list] [群号] [+页码]`：活动列表卡（按状态分组）。
 *
 * 每个活动一行按钮：`详情` / `报名` / `管理`（仅管理者）/ `订阅`，都是**回调**；
 * 纯文本降级给出 `/activity list +<页码>`（`+` 前缀与群号区分）。
 */
export function activityListCard(
  ctx: ActivityContext,
  groupId: string,
  userId: string,
  page = 1,
): CardResult {
  if (!isEnabled(ctx)) {
    return activityDeniedCard("活动模块未启用。");
  }
  const list = ctx.activity.listActivities(groupId);
  const groupLabel = ctx.helpers.displayGroup(groupId);
  const pageButton = (id: string, label: string, target: number): CardButton =>
    viewButton(id, label, "activity", "page", groupId, target);
  if (list.length === 0) {
    return cardFromText("活动列表", `群 ${groupLabel} 还没有活动。`, {
      rows: [[pageButton("refresh", "刷新", 1)]],
      footer: [
        "创建活动：/activity create <标题>（群管理员或以上）",
        `本群：${groupLabel}`,
      ],
    });
  }

  const current = paginate(list, page, LIST_PAGE_SIZE);
  const subscribed = isSubscribedTo(ctx, groupId, userId);
  const lines = [
    `**群**：${groupLabel}`,
    `**活动**：共 ${list.length} 个 · 第 ${current.page} / ${current.pageCount} 页`,
    "",
  ];
  const rows: CardButton[][] = [];
  for (const name of LIST_GROUPS) {
    const group = current.items.filter((activity) => listGroupOf(activity) === name);
    if (group.length === 0) {
      continue;
    }
    lines.push(`**${name}**`);
    for (const activity of group) {
      lines.push(listLine(ctx, activity));
      rows.push(listButtons(ctx, activity, userId, groupId, subscribed));
    }
    lines.push("");
  }
  rows.push([
    ...pagingButtons(current, pageButton),
    pageButton("refresh", "刷新", current.page),
  ]);

  const footer: string[] = [];
  if (current.page < current.pageCount) {
    footer.push(`下一页：/activity list +${current.page + 1}`);
  }
  if (current.page > 1) {
    footer.push(`上一页：/activity list +${current.page - 1}`);
  }
  if (list.some((activity) => canManageActivity(ctx, userId, activity))) {
    footer.push("管理入口只在你有权限的活动上显示。");
  }
  return cardFromText("活动列表", lines.join("\n"), { rows, footer });
}

function listLine(ctx: EnabledContext, activity: Activity): string {
  const count = ctx.activity.listRegistrations(activity.activityId).length;
  return `${escapeCardText(codeOf(activity))} ${escapeCardText(activity.title)} · 报名 ${count}${
    activity.capacity ? `/${activity.capacity}` : ""
  }`;
}

function listButtons(
  ctx: EnabledContext,
  activity: Activity,
  userId: string,
  groupId: string,
  subscribed: boolean,
): CardButton[] {
  const code = codeOf(activity);
  return [
    viewButton(`info-${code}`, "详情", "activity", "info", code),
    viewButton(`join-${code}`, "报名", "activity", "join", code),
    ...(canManageActivity(ctx, userId, activity)
      ? [viewButton(`manage-${code}`, "管理", "activity", "manage", code)]
      : []),
    subscribeToggleButton(`subscribe-${code}`, groupId, subscribed),
  ];
}

// ------------------------------------------------- 单个活动

/** `/activity info <#短码>` 与 `cb:activity:info`：详情卡（含查看者自己的权限入口）。 */
export function activityInfoCard(
  ctx: EnabledContext,
  { userId, code: rawCode }: ActivityRequest,
): CardResult {
  return withActivity(ctx, rawCode, (activity) => {
    const { activityId, groupId, capacity, heldSlots } = activity;
    const code = codeOf(activity);
    const registered = ctx.activity.listRegistrations(activityId).length;
    return renderResult({
      title: `活动详情 ${code}`,
      lines: [
        `**状态**：${activity.status}`,
        `**群**：${activityGroupLabel(ctx, activity)}`,
        `**报名**：${registered}${capacity ? ` / ${capacity}` : ""}${
          heldSlots > 0 ? `（待释放 ${heldSlots}）` : ""
        }`,
        ...(activity.startAt ? [`**开始**：${formatMonthDayTime(activity.startAt)}`] : []),
        `**候补**：${ctx.activity.listWaitlist(activityId).length}`,
        `**你的状态**：${viewerStatus(ctx, activityId, userId)}`,
        ...(activity.description ? ["", escapeCardText(activity.description)] : []),
      ],
      rows: [
        [
          viewButton("join", "我要报名", "activity", "join", code),
          viewButton("quit", "取消报名", "activity", "quit", code),
        ],
        canManageActivity(ctx, userId, activity)
          ? [
              viewButton("manage", "管理", "activity", "manage", code),
              viewButton("config", "配置", "activity", "config", code),
            ]
          : [
              subscribeToggleButton(
                "subscribe",
                groupId,
                isSubscribedTo(ctx, groupId, userId),
              ),
            ],
      ],
      footer: [
        `报名：/activity join ${code}`,
        `报名名单：/activity signups ${code}（管理者）`,
      ],
    });
  });
}

function viewerStatus(ctx: EnabledContext, activityId: string, userId: string): string {
  if (ctx.activity.findRegistration(activityId, userId)) {
    return "已报名";
  }
  const position = ctx.activity.waitlistPosition(activityId, userId);
  return position === undefined ? "未报名" : `候补第 ${position} 位`;
}

/** 管理卡入口（管理者专用）。 */
export function activityManageCard(
  ctx: EnabledContext,
  request: ActivityRequest,
): CardResult {
  return withManagedActivity(
    ctx,
    request,
    "需要群管理员或活动发布者权限。",
    (activity) => {
      const rich = manageCardOf(ctx, activity, request.userId);
      return { ok: true, text: rich.markdown, rich };
    },
  );
}

/** 配置卡入口（管理者专用）。 */
export function activityConfigCard(
  ctx: EnabledContext,
  request: ActivityRequest,
): CardResult {
  return withManagedActivity(
    ctx,
    request,
    "需要群管理员或活动发布者权限。",
    (activity) => cardResult(configCardOf(ctx, activity, request.userId)),
  );
}

/** `cb:activity:preview:<短码>`：把成员卡预览给操作者本人（不发群）。 */
export function activityPreviewCard(
  ctx: EnabledContext,
  request: ActivityRequest,
): CardResult {
  return withManagedActivity(
    ctx,
    request,
    "预览活动卡片需要群管理员或发布者权限。",
    (activity) => cardResult(activityMemberCard(ctx, activity, request.userId)),
  );
}

/** 管理类操作的统一反馈：结果行 + 刷新后的管理卡内容。 */
export function activityManageNotice(
  ctx: EnabledContext,
  { userId, replyGroupId }: ActivityRequest,
  activityId: string,
  outcome: { ok: boolean; text: string },
): CardResult {
  const activity = ctx.activity.getActivity(activityId);
  const code = codeOf(activity);
  return renderResult(
    {
      title: `活动管理 ${code}`,
      lines: [
        ...mentionLines(ctx, replyGroupId, userId),
        outcome.text,
        "",
        ...manageCardOf(ctx, activity, userId).markdown.split("\n"),
      ],
      rows: [
        [
          viewButton("signups", "报名名单", "activity", "signups", code, 1),
          viewButton("resend", "重发卡片", "activity", "resend", code),
        ],
        [
          viewButton("info", "查看详情", "activity", "info", code),
          viewButton("manage", "刷新管理", "activity", "manage", code),
        ],
      ],
    },
    outcome.ok,
  );
}
