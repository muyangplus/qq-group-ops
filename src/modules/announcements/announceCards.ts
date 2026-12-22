import { buildKeyboard, type CardButton } from "../../bot/cardTemplate.js";
import {
  actionButton,
  cardFromText,
  type CardResult,
  viewButton,
} from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { ANNOUNCE_USAGE } from "./announceUsage.js";
import {
  ANNOUNCEMENT_NEXT_TIMES,
  minuteKeyOf,
  type ScheduledAnnouncement,
  type ScheduledAnnouncementService,
} from "./scheduledAnnouncements.js";

/** 渲染卡片要用到的东西（指令层校验完再给，这里不再判断「服务有没有装配」）。 */
export interface AnnounceDeps {
  readonly service: ScheduledAnnouncementService;
  /** 定时发言总开关（`/config`）。 */
  readonly globalEnabled: boolean;
  readonly displayGroup: (groupId: string) => string;
  /** 按钮里的指令前缀：群里是 `/announce`，私信里带上群号。 */
  readonly command: string;
}

/** 单条任务的预览卡：形态 / 时间表 / 状态 / **后五次执行时间** + 常用动作按钮。 */
export function previewCard(
  deps: AnnounceDeps,
  task: ScheduledAnnouncement,
  index: number,
): CardResult {
  const rich = deps.service.preview(task, {
    groupLabel: deps.displayGroup(task.groupId),
    globalEnabled: deps.globalEnabled,
    count: ANNOUNCEMENT_NEXT_TIMES,
    title: `定时发言 #${index}`,
  });
  const rows: CardButton[][] = [
    [
      actionButton("announce-on", "启用", `${deps.command} on ${index}`),
      actionButton("announce-off", "停用", `${deps.command} off ${index}`),
      actionButton("announce-send", "试发", `${deps.command} send ${index}`),
    ],
    [
      actionButton("announce-del", "删除", `${deps.command} del ${index}`),
      viewButton("announce-list", "列表", "cmd", "run", deps.command),
      viewButton("help", "帮助", "help", "topic", "announce"),
    ],
  ];
  const keyboard = buildKeyboard(rows);
  const message: RichMessage = {
    ...rich,
    ...(keyboard !== undefined ? { keyboard } : {}),
  };
  return { ok: true, text: rich.text, rich: message };
}

/** 列表卡：每条任务的状态、形态与最近两次执行时间。 */
export function listCard(deps: AnnounceDeps, groupId: string): CardResult {
  const tasks = deps.service.list(groupId);
  if (tasks.length === 0) {
    return cardFromText("定时发言", `本群还没有定时发言。\n\n${ANNOUNCE_USAGE}`, {
      rows: [
        [
          viewButton("help", "帮助", "help", "topic", "announce"),
          viewButton("announce-add", "新建提示", "cmd", "run", `${deps.command} add `),
        ],
      ],
    });
  }
  const lines = deps.globalEnabled
    ? []
    : ["⚠️ 定时发言的**总开关**关着：下面这些任务都不会触发。", ""];
  for (const [position, task] of tasks.entries()) {
    lines.push(...taskLines(deps.service, task, position + 1));
  }
  lines.push(
    "",
    `用 ${deps.command} show <编号> 看后 ${ANNOUNCEMENT_NEXT_TIMES} 次执行时间与完整预览；` +
      `${deps.command} on <编号> 启用（新建的任务默认停用）。`,
  );
  return cardFromText("定时发言", lines.join("\n"), {
    rows: [
      [
        viewButton("announce-help", "用法", "help", "topic", "announce"),
        viewButton("announce-refresh", "刷新", "cmd", "run", deps.command),
      ],
    ],
  });
}

function taskLines(
  service: ScheduledAnnouncementService,
  task: ScheduledAnnouncement,
  index: number,
): string[] {
  const { content } = task;
  const shape = [
    content.mode === "card" ? "卡片" : "纯文本",
    ...(content.buttons.length > 0 ? [`${content.buttons.length} 个按钮`] : []),
    ...(content.quote !== undefined ? ["引用块"] : []),
  ].join("、");
  const next = service.nextTimes(task.cron, 2).map(shortTime);
  return [
    `**#${index}** ${task.enabled ? "✅ 已启用" : "⏸ 已停用"} · \`${task.cron}\``,
    `  ${shape} · ${content.text.split("\n")[0] ?? ""}`,
    next.length > 0
      ? `  下次：${next.join(" · ")}`
      : "  下次：算不出来（cron 的日期组合不存在）",
  ];
}

/** 列表里省掉年份：`MM-DD HH:mm`。 */
function shortTime(time: Date): string {
  return minuteKeyOf(time).slice("YYYY-".length);
}
