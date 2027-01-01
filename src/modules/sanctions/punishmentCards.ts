import {
  type CardButton,
  escapeCardText,
  renderCard,
} from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { formatDuration } from "../../kernel/duration.js";
import { formatDisplayTime } from "../../kernel/timeFormat.js";
import {
  customMuteFooter,
  describePunishmentActions,
  excerptLines,
  ruleLine,
  punishButton,
  punishmentRows,
  STYLE_PRIMARY,
} from "./cardParts.js";
import type { PunishmentActions } from "./punishmentRepository.js";

/** 处罚的私信卡片（§B7）：处罚通知、修改禁言时长、处理回执。 */

/** 常用禁言时长预设（点击即生效，自定义走 `/punish mute`）。 */
export const MUTE_PRESETS: readonly { label: string; seconds: number }[] = [
  { label: "10分钟", seconds: 10 * 60 },
  { label: "1小时", seconds: 60 * 60 },
  { label: "1天", seconds: 24 * 60 * 60 },
  { label: "7天", seconds: 7 * 24 * 60 * 60 },
];

export interface PunishmentCardInput {
  /** 群展示名（群号 / #群短码）。 */
  groupLabel: string;
  /** 当事人展示名（QQ号 / #用户短码）。 */
  userLabel: string;
  /** 处罚记录短码（不含 `#`）。 */
  recordId: string;
  /** 命中的规则说明。 */
  ruleReason: string;
  /** 触发处罚的消息原文；`''` 表示未保留。**只在私信卡片里展示**。 */
  messageExcerpt: string;
  actions: PunishmentActions;
  /** 执行结果（`recall+mute_failed` …）。 */
  detail: string;
  createdAt: Date;
  /** 平台不支持按钮时只渲染 Markdown。 */
  withButtons: boolean;
  /** 该接收者是否有全局黑名单权限（全局超管）。 */
  canBlacklistGlobal: boolean;
  /** 卡片会发到群里：不带命中的规则与消息原文。 */
  inGroup?: boolean;
}

/** 处罚通知卡（推送给订阅了「处罚通知」的审核员及以上成员，也用作处罚详情）。 */
export function buildPunishmentNoticeCard(
  input: PunishmentCardInput,
): RichMessage {
  const inGroup = input.inGroup ?? false;
  return renderCard({
    title: "处罚通知",
    lines: [
      ...(inGroup ? [] : excerptLines(input.messageExcerpt)),
      `**群**：${escapeCardText(input.groupLabel)}`,
      `**当事人**：${escapeCardText(input.userLabel)}`,
      `**处罚记录**：#${input.recordId}`,
      ruleLine(input, inGroup),
      `**执行动作**：${describePunishmentActions(input.actions)}`,
      ...(input.detail ? [`**执行结果**：${escapeCardText(input.detail)}`] : []),
      "",
      `**时间**：${formatDisplayTime(input.createdAt)}`,
      "",
      "**说明**：解除会按记录逐项撤销（撤回与移出群无法撤销）。",
    ],
    ...(input.withButtons ? { rows: punishmentRows(input) } : {}),
    footer: customMuteFooter(input.recordId),
  });
}

/** 预设时长子卡：点一下就改禁言时长。 */
export function buildMuteOptionsCard(input: {
  recordId: string;
  userLabel: string;
  groupLabel: string;
  currentSeconds: number;
  withButtons: boolean;
}): RichMessage {
  const record = `#${input.recordId}`;
  return renderCard({
    title: "修改禁言时长",
    lines: [
      `**处罚记录**：${record}`,
      `**当事人**：${escapeCardText(input.userLabel)}`,
      `**群**：${escapeCardText(input.groupLabel)}`,
      `**当前**：${input.currentSeconds > 0 ? `禁言 ${formatDuration(input.currentSeconds)}` : "未禁言"}`,
    ],
    ...(input.withButtons ? { rows: muteOptionRows(input.recordId) } : {}),
    footer: [
      `自定义时长：/punish mute ${record} <秒>`,
      // 有按钮时「解除禁言」不重复写指令
      ...(input.withButtons ? [] : [`解除禁言：/punish mute ${record} 0`]),
    ],
  });
}

function muteOptionRows(recordId: string): CardButton[][] {
  const presets = MUTE_PRESETS.map((preset, index) =>
    punishButton(
      `preset-${index}`,
      preset.label,
      "setmute",
      [recordId, preset.seconds],
      { style: STYLE_PRIMARY },
    ),
  );
  return [
    presets.slice(0, 2),
    presets.slice(2),
    [
      punishButton("unmute", "解除禁言", "setmute", [recordId, 0]),
      punishButton("back", "返回处罚", "view", [recordId]),
    ],
  ];
}

/** 通用处理回执卡（动作结果 + 返回入口）。 */
export function buildModerationReceipt(input: {
  title: string;
  lines: readonly string[];
  recordId: string;
  withButtons: boolean;
}): RichMessage {
  return renderCard({
    title: input.title,
    lines: input.lines,
    ...(input.withButtons
      ? { rows: [[punishButton("view", "查看处罚", "view", [input.recordId])]] }
      : {}),
    footer: customMuteFooter(input.recordId),
  });
}
