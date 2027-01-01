import { escapeCardText, renderCard, type CardButton } from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { PROFILE_ENTRY_YEARS } from "../profile/userProfiles.js";
import {
  BIND_GROUP_PAGE_SIZE,
  COLLEGE_PAGE_SIZE,
  activityButton,
  cancelActivityButton,
  code as codeOf,
  commandButton,
  formatCloseAt,
  formatLinks,
  formatMonthDayTime,
  notifyCreatorButton,
  paginate,
  pagingButtons,
  promotionLabel,
  restrictionLabel,
  statusLabel,
  type ActivityCardInput,
  type CardView,
} from "./activityCardsCore.js";
import { formatLead } from "./activityFormat.js";
import { formatQuestions } from "./activitySignupForm.js";
import { ruleField, type Activity, type RuleKind, type RuleMode } from "./activityCore.js";

/** 管理者配置活动用的卡片：配置卡，以及绑定群 / 学院年级限制两张子卡。 */

/** 配置卡上的名额快捷值；`undefined` = 不限。 */
const CAPACITY_PRESETS = [10, 20, 50, undefined] as const;

/** 配置卡：`/activity create` 之后返回；`cb:activity:config:<短码>` 也打开。 */
export function renderConfigCard(view: CardView, input: ActivityCardInput): RichMessage {
  const { activity } = input;
  const code = codeOf(activity);
  return renderCard({
    title: `活动配置 ${code}`,
    lines: configLines(view, input),
    rows: [
      [
        ...CAPACITY_PRESETS.map((value) => capacityButton(activity, value)),
        // 需要自由数值的动作 = 指令按钮（点击预填，用户补参数）
        commandButton("capacity-custom", "自定", `/activity set ${code} capacity `, { fillOnly: true }),
      ],
      [
        activityButton("college", "学院限制", "college", code, "allow", 1),
        activityButton("year", "年级限制", "year", code, "allow", 1),
        commandButton("questions", "附加题", `/activity set ${code} questions `, { fillOnly: true }),
      ],
      [
        activityButton("closeAt-clear", "不限截止", "set", code, "closeAt", "clear"),
        commandButton("closeAt-custom", "自定义", `/activity set ${code} closeAt `, { fillOnly: true }),
        activityButton("bindGroups", "绑定群", "bindings", code),
      ],
      [
        activityButton(
          "promotion",
          activity.waitlistPromotion === "auto" ? "递补 自动" : "递补 手动",
          "set",
          code,
          "waitlistPromotion",
          activity.waitlistPromotion === "auto" ? "manual" : "auto",
        ),
        notifyCreatorButton(activity),
      ],
      [
        activityButton("preview", "预览卡片", "preview", code),
        activityButton("open", "开放报名", "open", code, {
          style: 1,
          modal: {
            content: "开放报名并将卡片发送到群？",
            confirmText: "开放",
            cancelText: "取消",
          },
        }),
        cancelActivityButton(activity, "取消", "确认"),
      ],
    ],
    footer: [`活动管理：/activity set ${code} <字段> <值>`],
  });
}

function configLines(view: CardView, input: ActivityCardInput): string[] {
  const { activity } = input;
  const { capacity, groupId } = activity;
  const registered = input.registrations.length;
  // 绑定群由调用方提供（`ActivityService.listBoundGroups`），缺省回落到归属群
  const groups = input.boundGroups ?? (groupId ? [groupId] : []);
  const boundLabel =
    groups.map((id) => escapeCardText(groupLabel(view, id))).join("、") ||
    "（未绑定）";
  return [
    `**短码**：${codeOf(activity)}`,
    `**标题**：${escapeCardText(activity.title)}`,
    `**状态**：${statusLabel(activity, view.now)}`,
    capacity === undefined
      ? `**名额**：不限（已报名 ${registered}）`
      : `**名额**：${capacity}（已报名 ${registered} · 待释放 ${activity.heldSlots}）`,
    `**限制**：${restrictionLabel(activity)}`,
    `**截止**：${formatCloseAt(activity, view.now)}`,
    `**开始**：${
      activity.startAt === undefined ? "未设置" : formatMonthDayTime(activity.startAt)
    }（${
      activity.remindBeforeMinutes === undefined
        ? "开始前不私信提醒"
        : `提前 ${formatLead(activity.remindBeforeMinutes)}私信已报名的成员`
    }）`,
    `**定时提醒**：${
      activity.remindAt === undefined ? "未设置" : formatMonthDayTime(activity.remindAt)
    }`,
    `**递补**：${promotionLabel(activity)}`,
    `**提醒@全体**：${activity.mentionAll ? "开" : "关"}（开放报名时 @ 一次，每群每天 1 次；需先开启总开关）`,
    `**报名通知**：${activity.notifyCreator ? "开" : "关"}（有人报名时私信发起人）`,
    ...(activity.questions?.length
      ? [
          `**附加问题**：${escapeCardText(formatQuestions(activity.questions), 600)}（请勿收集身份证号、银行卡号）`,
        ]
      : []),
    `**绑定群**：${boundLabel}（发布与满员广播均发送到这些群）`,
    ...formatLinks(activity),
  ];
}

function capacityButton(activity: Activity, value: number | undefined): CardButton {
  const label = value === undefined ? "不限" : String(value);
  const selected = value === activity.capacity;
  return activityButton(
    `capacity-${label}`,
    selected ? `● ${label}` : label,
    "set",
    codeOf(activity),
    "capacity",
    value ?? "clear",
    { style: selected ? 4 : undefined },
  );
}

export interface BindGroupsCardInput {
  activity: Activity;
  groups: readonly string[];
  page?: number;
}

/**
 * 绑定群子卡（§B4）：列出所有绑定群。
 *
 * 新增绑定需要群号（自由文本），走**指令按钮**；解绑已有的群是固定动作，走**回调**。
 */
export function renderBindGroupsCard(
  view: CardView,
  { activity, groups, page: wantedPage }: BindGroupsCardInput,
): RichMessage {
  const code = codeOf(activity);
  const { page, pageCount, items, firstSerial } = paginate(
    groups,
    wantedPage,
    BIND_GROUP_PAGE_SIZE,
  );

  const lines = [
    `**活动**：${code} ${escapeCardText(activity.title)}`,
    `**绑定群**：${groups.length} 个 · 第 ${page} / ${pageCount} 页`,
    "绑定群会收到发布卡片与满员广播。",
    "",
    ...(items.length === 0
      ? ["（暂无绑定群，可点击下方「绑定群」添加）"]
      : items.map((groupId, index) => {
          const own = groupId === activity.groupId ? "（归属群）" : "";
          return `${firstSerial + index}. ${escapeCardText(groupLabel(view, groupId))}${own}`;
        })),
    ...(pageCount > 1
      ? ["", `（共 ${groups.length} 个，每页 ${BIND_GROUP_PAGE_SIZE} 个，可翻页）`]
      : []),
  ];

  const unbindRow = items.map((groupId, index) =>
    activityButton(`unbind-${index}`, "解绑", "unbind", code, groupId, page, {
      style: 3,
    }),
  );
  const paging = pagingButtons({ page, pageCount }, (id, label, target) =>
    activityButton(id, label, "bindings", code, target),
  );
  return renderCard({
    title: `绑定群 ${code}`,
    lines,
    rows: [
      unbindRow,
      [
        commandButton("bind", "绑定群", `/activity bind ${code} `, { fillOnly: true }),
        activityButton("back", "返回配置", "config", code),
      ],
      paging,
    ].filter((row) => row.length > 0),
    footer: [
      `绑定：/activity bind ${code} <群号|#群短码>`,
      `解绑：/activity unbind ${code} <群号|#群短码>`,
    ],
  });
}

export interface RulesCardInput {
  activity: Activity;
  kind: RuleKind;
  mode: RuleMode;
  page?: number;
}

/** 学院 / 年级限制子卡（配置卡入口）：点一下切换选中。 */
export function renderRulesCard(
  view: CardView,
  { activity, kind, mode, page: wantedPage }: RulesCardInput,
): RichMessage {
  const code = codeOf(activity);
  const isCollege = kind === "college";
  const isAllow = mode === "allow";
  const selected = new Set(activity[ruleField(kind, mode)]);
  const choices = isCollege
    ? (view.options.roster?.listColleges() ?? [])
    : [...PROFILE_ENTRY_YEARS];
  const { page, pageCount, items } = paginate(
    choices,
    wantedPage,
    isCollege ? COLLEGE_PAGE_SIZE : choices.length,
  );

  const choiceButtons = items.map((option) =>
    activityButton(
      `option-${option}`,
      `${selected.has(option) ? "● " : ""}${option}`,
      kind,
      code,
      mode,
      page,
      option,
    ),
  );
  const paging = pagingButtons({ page, pageCount }, (id, label, target) =>
    activityButton(id, label, kind, code, mode, target),
  );
  return renderCard({
    title: `${isCollege ? "学院限制" : "年级限制"} ${code}`,
    lines: [
      `**活动**：${code} ${escapeCardText(activity.title)}`,
      `**模式**：${isAllow ? "白名单（仅这些可报名）" : "黑名单（这些不能报名）"}`,
      `**已选**：${[...selected].join("、") || "（未选择，表示不限）"}`,
      "",
      isCollege
        ? "点击切换选中状态（● 表示已选）；学院来自班级库。"
        : "点击切换选中状态（● 表示已选）。",
    ],
    rows: [
      // 一行按钮总长 ≤12 字：学院名一行 1 个；年级带 `● ` 标记时每个 4 字，一行 3 个（全选也不超）
      ...chunk(choiceButtons, isCollege ? 1 : 3),
      [
        activityButton(
          "mode",
          isAllow ? "白名单" : "黑名单",
          kind,
          code,
          isAllow ? "deny" : "allow",
          1,
        ),
        activityButton("clear", "清空", kind, code, mode, page, "clear", {
          style: 3,
        }),
      ],
      ...(paging.length > 0 ? [paging] : []),
      [activityButton("back", "返回配置", "config", code)],
    ],
    footer: [`第 ${page} / ${pageCount} 页`],
  });
}

function groupLabel(view: CardView, groupId: string): string {
  return view.options.groupLabel?.(groupId) ?? groupId;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    rows.push(items.slice(start, start + size));
  }
  return rows;
}
