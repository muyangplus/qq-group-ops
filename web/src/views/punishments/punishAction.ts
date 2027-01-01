import type {
  AdminApiPunishmentAction,
  AdminApiPunishmentActionResult,
  AdminApiPunishmentItem,
} from "@/api/admin";

/** 正在二次确认的动作；`scope` 只有拉黑用得到。 */
export interface PunishTarget {
  record: AdminApiPunishmentItem;
  action: AdminApiPunishmentAction;
  scope: "group" | "global";
}

export interface PunishBody {
  note?: string;
  seconds?: number;
  scope?: "group" | "global";
  reason?: string;
  days?: number;
}

export interface PunishDialogTexts {
  title: string;
  confirm: string;
  /** 移出群 / 拉黑**不可逆**：确认按钮用危险色，跟「解除」「改时长」区分开。 */
  danger: boolean;
}

/** 点一下就能选的时长；前四个与机器人卡片上的一样。 */
export const MUTE_PRESETS = [
  { label: "10 分钟", seconds: 600 },
  { label: "1 小时", seconds: 3_600 },
  { label: "1 天", seconds: 86_400 },
  { label: "7 天", seconds: 604_800 },
  { label: "立即解除禁言", seconds: 0 },
] as const;

/** 弹窗标题 / 按钮按动作（+ 拉黑范围）给不同的问法，别让「全局」藏在正文里。 */
export function punishDialogTexts(target: PunishTarget | null): PunishDialogTexts {
  if (target === null) {
    return { title: "", confirm: "确认", danger: false };
  }
  switch (target.action) {
    case "release":
      return { title: "解除处罚？", confirm: "确认解除", danger: false };
    case "mute":
      return { title: "修改禁言时长？", confirm: "确认修改", danger: false };
    case "kick":
      return { title: "移出群？", confirm: "确认移出", danger: true };
    case "blacklist":
      return target.scope === "global"
        ? { title: "拉黑（全局）？", confirm: "确认全局拉黑", danger: true }
        : { title: "拉黑（本群）？", confirm: "确认拉黑", danger: true };
  }
}

/** 按动作组请求体；输入不合法时返回要显示的原因（不等服务端回 400）。 */
export function buildPunishBody(
  target: PunishTarget,
  input: { note: string; seconds: string; days?: number | null | undefined },
): PunishBody | string {
  const note = input.note.trim();
  switch (target.action) {
    case "release":
      return note.length > 0 ? { note } : {};
    case "mute": {
      const seconds = input.seconds.trim();
      // 只收整数秒：小数 / 负数 / 空 / 带单位都算非法
      if (seconds === "") {
        return "请选择禁言时长。";
      }
      return /^\d+$/.test(seconds)
        ? { seconds: Number.parseInt(seconds, 10) }
        : "时长必须为整数，例如 10 分钟。";
    }
    case "kick":
      return {};
    case "blacklist":
      if (input.days === null) {
        return "请填写拉黑天数。";
      }
      return {
        scope: target.scope,
        ...(note.length > 0 ? { reason: note } : {}),
        ...(input.days !== undefined ? { days: input.days } : {}),
      };
  }
}

/** 回执：`acceptedAppeals` 是「处置即回应申诉」的连带结果，要把条数照实说给操作者。 */
export function punishNotice(result: AdminApiPunishmentActionResult): string {
  return result.acceptedAppeals > 0
    ? `${result.message}，并已将 ${result.acceptedAppeals} 条待处理申诉标记为已通过。`
    : result.message;
}
