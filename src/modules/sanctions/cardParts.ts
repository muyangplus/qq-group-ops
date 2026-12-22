import {
  type CardButton,
  type CardButtonStyle,
  escapeCardText,
} from "../../bot/cardTemplate.js";
import { viewButton } from "../../bot/commandKit.js";
import type { KeyboardModal } from "../../infra/qq/qqOfficial.js";
import type { PunishmentActions } from "./punishmentRepository.js";

/**
 * 处罚卡与申诉卡共用的部件。
 *
 * ⚠️ 真机踩过两次的坑：**1:1 私信卡片的按钮一律不写 `permission.specifyUserIds`** ——
 * 客户端会把「指定用户」误判成「无权限操作」（全局超管点自己收到的卡也一样）。
 * 私信卡片的权限**只在服务端校验**（审核员及以上；全局拉黑额外要求全局超管）。
 */

export const STYLE_PRIMARY = 1 as const;
export const STYLE_DANGER = 3 as const;

/**
 * 原文行（§B7）：**只在私信卡片上调用**，群里那张处罚通知不带原文与规则名。
 *
 * 固定放在标题下第一段，用引用段落展示；没保留原文时说明是「没开启保留」而不是「丢了」。
 */
export function excerptLines(excerpt: string): string[] {
  const text = excerpt.trim();
  if (text.length === 0) {
    return ["**原文**：（未保留 · 本群未开启消息保留）", ""];
  }
  return ["**原文**：", `> ${escapeCardText(text)}`, ""];
}

/**
 * 「命中规则」行。规则说明里带着关键词 / 正则原文，群里不能出现（会被平台判「消息内容违规」），
 * 群内只提示去私信看；同一张卡在群里也不要带 {@link excerptLines}。
 */
export function ruleLine(
  { recordId, ruleReason }: { recordId: string; ruleReason: string },
  inGroup: boolean,
): string {
  return inGroup
    ? `**命中规则**：群内不显示，请私聊机器人发送 /punish #${recordId} 查看`
    : `**命中规则**：${escapeCardText(ruleReason) || "（关键词）"}`;
}

/** 处罚动作的中文描述（卡片正文用）。 */
export function describePunishmentActions(actions: PunishmentActions): string {
  const parts: string[] = [];
  if (actions.recalled) {
    parts.push("撤回消息");
  }
  if (actions.muted) {
    parts.push(
      actions.muteDurationSeconds > 0
        ? `禁言 ${formatDuration(actions.muteDurationSeconds)}`
        : "禁言",
    );
  }
  if (actions.kicked) {
    parts.push("移出群");
  }
  if (actions.blacklist === "group") {
    parts.push("拉黑（本群）");
  } else if (actions.blacklist === "global") {
    parts.push("拉黑（全局）");
  }
  return parts.length > 0 ? parts.join(" + ") : "仅警告";
}

const DURATION_UNITS = [
  { seconds: 24 * 60 * 60, label: "天" },
  { seconds: 60 * 60, label: "小时" },
  { seconds: 60, label: "分钟" },
] as const;

/** 秒 → 中文时长：用能整除的最大单位（仅用于展示）。 */
export function formatDuration(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  const unit = DURATION_UNITS.find(
    (item) => value >= item.seconds && value % item.seconds === 0,
  );
  return unit ? `${value / unit.seconds} ${unit.label}` : `${value} 秒`;
}

/** `cb:punish:<action>:<处罚短码>[:参数]` 按钮。 */
export function punishButton(
  id: string,
  label: string,
  action: string,
  args: readonly (string | number)[],
  options: { style?: CardButtonStyle; modal?: KeyboardModal } = {},
): CardButton {
  return { ...viewButton(id, label, "punish", action, ...args), ...options };
}

/** 调整处罚的按钮行（处罚通知卡与申诉通知卡共用）。 */
export function punishmentRows(input: {
  recordId: string;
  canBlacklistGlobal: boolean;
}): CardButton[][] {
  const id = input.recordId;
  return [
    [
      punishButton("release", "解除处罚", "release", [id], {
        style: STYLE_PRIMARY,
      }),
      punishButton("mute", "禁言时长", "mute", [id]),
      punishButton("view", "详情", "view", [id]),
    ],
    [
      punishButton("kick", "踢出", "kick", [id], {
        modal: confirmModal("确认把该成员移出群？"),
      }),
      punishButton("blacklist-group", "拉黑本群", "blacklist", [id, "group"], {
        style: STYLE_DANGER,
        modal: confirmModal("确认拉黑本群？会先移出群，并加入本群黑名单。"),
      }),
      ...(input.canBlacklistGlobal
        ? [
            punishButton(
              "blacklist-global",
              "拉黑全局",
              "blacklist",
              [id, "global"],
              {
                style: STYLE_DANGER,
                modal: confirmModal(
                  "确认拉黑全局？会在所有绑定群移出该成员，并拒绝其入群申请。",
                ),
              },
            ),
          ]
        : []),
    ],
  ];
}

/** 页脚只保留按钮做不到的动作：自定义禁言时长。 */
export function customMuteFooter(recordId: string): string[] {
  return [`自定义禁言时长：/punish mute #${recordId} <秒>`];
}

function confirmModal(content: string): KeyboardModal {
  return { content, confirmText: "确认", cancelText: "取消" };
}
