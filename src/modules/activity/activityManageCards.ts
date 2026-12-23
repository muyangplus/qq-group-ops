import { ActivityStatus } from "../../kernel/enums.js";
import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { UserProfile } from "../profile/userProfiles.js";
import {
  SIGNUP_PAGE_SIZE,
  activityButton,
  cancelActivityButton,
  code as codeOf,
  commandButton,
  distribution,
  formatCloseAt,
  formatMonthDayTime,
  notifyCreatorButton,
  paginate,
  pagingButtons,
  promotionLabel,
  signupLine,
  waitlistSummary,
  type ActivityCardInput,
  type CardView,
} from "./activityCardsCore.js";

/** 管理者查看与处理报名用的卡片：管理卡与名单卡。 */

/** 管理卡：`cb:activity:manage:<短码>`。 */
export function renderManageCard(view: CardView, input: ActivityCardInput): RichMessage {
  const { activity, registrations } = input;
  const { capacity, heldSlots } = activity;
  const code = codeOf(activity);
  const isOpen = activity.status === ActivityStatus.Open;
  const profiles = registrations
    .map((registration) => view.options.profiles?.get(registration.userId))
    .filter((profile): profile is UserProfile => profile !== undefined);

  return renderCard({
    title: `活动管理 ${code}`,
    lines: [
      `**报名**：${registrations.length}${capacity === undefined ? " 人（不限名额）" : ` / ${capacity}`}`,
      `**候补**：${(input.waitlist ?? []).length} 人`,
      `**待释放名额**：${heldSlots}`,
      `**学院分布**：${distribution(profiles.map((profile) => profile.college))}`,
      `**年级分布**：${distribution(profiles.map((profile) => profile.year))}`,
      ...(activity.startAt ? [`**开始**：${formatMonthDayTime(activity.startAt)}`] : []),
      `**截止**：${formatCloseAt(activity, view.now)}`,
      `**递补**：${promotionLabel(activity)}`,
    ],
    rows: [
      [
        activityButton("signups", "报名名单", "signups", code, 1),
        // 统计图片服务未装配时不生成入口
        ...(view.options.stats
          ? [activityButton("stats", "统计图片", "stats", code)]
          : []),
      ],
      [
        // 只在有冻结名额（手动递补模式下有人取消）时才需要释放
        ...(heldSlots > 0
          ? [
              activityButton("release", "释放名额", "release", code, {
                style: 1,
                modal: {
                  content: "释放一个冻结名额：优先递补候补第一位。",
                  confirmText: "释放",
                  cancelText: "返回",
                },
              }),
            ]
          : []),
        activityButton("resend", "重发卡片", "resend", code),
      ],
      [
        activityButton(
          "status",
          isOpen ? "关闭报名" : "开放报名",
          "status",
          code,
          isOpen ? "close" : "open",
        ),
        cancelActivityButton(activity, "取消活动", "取消活动"),
      ],
      [
        activityButton(
          "mentionAll",
          activity.mentionAll ? "提醒全体 关" : "提醒全体 开",
          "set",
          code,
          "mentionAll",
          activity.mentionAll ? "off" : "on",
        ),
        notifyCreatorButton(activity),
      ],
      [
        activityButton("copy", "复制", "copy", code, {
          modal: {
            content: "复制成一个新草稿？报名和时间不会带过去。",
            confirmText: "复制",
            cancelText: "返回",
          },
        }),
        activityButton("share", "分享", "share", code),
        commandButton("startAt", "开始时间", `/activity set ${code} startAt `, { fillOnly: true }),
        commandButton("remindBefore", "提前提醒", `/activity set ${code} remindBefore `, {
          fillOnly: true,
        }),
      ],
    ],
  });
}

/** 名单卡：每页 5 人（§卡片规范 v2），管理者专用；`full` 才带学号与学院。 */
export function renderSignupsCard(
  view: CardView,
  input: ActivityCardInput & { page?: number; full?: boolean },
): RichMessage {
  const { activity, registrations, full = false } = input;
  const waitlist = input.waitlist ?? [];
  const code = codeOf(activity);
  const { page, pageCount, items, firstSerial } = paginate(
    registrations,
    input.page,
    SIGNUP_PAGE_SIZE,
  );

  return renderCard({
    title: `报名名单 ${code}`,
    lines: [
      `**活动**：${code} ${escapeCardText(activity.title)}`,
      `**报名**：${registrations.length}${activity.capacity === undefined ? "" : ` / ${activity.capacity}`} · 第 ${page} / ${pageCount} 页`,
      `**显示**：${full ? "完整信息（含学号 / 学院）" : "默认（不含学号 / 学院）"}`,
      "",
      ...items.map((registration, index) => {
        const profile = view.options.profiles?.get(registration.userId);
        return `${firstSerial + index}. ${signupLine(registration, profile, full)}`;
      }),
      ...(waitlist.length > 0 ? ["", `**候补**：${waitlistSummary(waitlist)}`] : []),
    ],
    rows: [
      [
        ...pagingButtons({ page, pageCount }, (id, label, target) =>
          activityButton(id, label, "signups", code, target, full ? "full" : undefined),
        ),
        activityButton(
          "full",
          full ? "默认信息" : "完整信息",
          "signups",
          code,
          page,
          full ? undefined : "full",
        ),
      ],
      // 导出服务未装配时不生成入口
      ...(view.options.exportService
        ? [[activityButton("export", "导出 CSV", "export", code, { style: 1 })]]
        : []),
    ],
    footer: ["名单只对管理者可见；默认不含学号与学院。"],
  });
}
