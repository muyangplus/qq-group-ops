/** 活动指令的用法文案与参数解析。 */

import { parseList } from "../../bot/commandKit.js";
import { normalizeYear } from "../profile/userProfiles.js";
import type { ActivityLink } from "./activity.js";

export const ACTIVITY_USAGE = [
  "用法：",
  "  /activity                                查看本群活动列表",
  "  /activity list <群号|#群短码>             查看指定群活动",
  "  /activity create <标题>                   创建活动（群管理员+；私信需先写群号）",
  "  /activity set <#活动短码> <字段> <值>       配置（标题/简介/名额/群号/链接/学院/年级限制）",
  "  /activity open <#活动短码>                 开放报名并将卡片发送到所有绑定群",
  "  /activity copy <#活动短码> [新标题]         复制为新草稿（不含报名名单和时间）",
  "  /activity share <#活动短码>                 生成分享链接（扫码添加机器人后收到活动卡片）",
  "  /activity close|/activity cancel <#活动短码>  关闭 / 取消活动",
  "  /activity bind <#活动短码> <群号|#群短码>   绑定发布/广播的目标群（可多个）",
  "  /activity unbind <#活动短码> <群号|#群短码> 解绑目标群",
  "  /activity join <#活动短码> [备注]           报名（需 /profile 完整；群内结果仅私信）",
  "  /activity quit <#活动短码>                 取消报名（群内结果仅私信）",
  "  /activity info <#活动短码>                 活动详情",
  "  /activity signups <#活动短码>              报名名单（群管理员/发布者）",
].join("\n");

export const ACTIVITY_SET_USAGE = [
  "用法：/activity set <#活动短码> <字段> <值>",
  "字段（大小写不敏感，clear 清空）：",
  "  title <标题>                              活动标题",
  "  desc <简介>                               活动简介",
  "  capacity <人数>                            名额上限",
  "  group <群号>                               展示用活动群号",
  "  link <url> / link <说明=url>               追加一个链接（可多次）",
  "  links clear                               清空链接",
  "  startAt <MM-DD HH:mm>                     活动开始时间",
  "  remindBefore <30分钟|2小时|1天>             开始前私信已报名的成员（默认不提醒）",
  "  allowColleges / denyColleges <学院列表>     学院白名单 / 黑名单",
  "  allowYears / denyYears <年级列表>           年级白名单 / 黑名单（22/23/…）",
  "  questions <题目>                          报名附加问题，格式：",
  "      组别=A组/B组；尺码=S/M/L；备注（选填）",
  "",
  "绑定群（发布与满员广播的目标群，可多个）：",
  "  /activity bind <#活动短码> <群号|#群短码>     绑定",
  "  /activity unbind <#活动短码> <群号|#群短码>   解绑",
].join("\n");

/**
 * 群展示名列表：`群号 / 短码`，空列表返回空串（调用方自己给「（无）」）。
 *
 * 回执里列出各群发送结果时用它，避免直接暴露 openid。
 */
export function formatGroupList(
  groupIds: readonly string[],
  label: (groupId: string) => string,
): string {
  return groupIds.map((groupId) => label(groupId)).join("、");
}

/** 年级列表：22 / 2022 都接受，统一存 2 位。 */
export function parseYearList(value: string): string[] {
  // normalizeYear 现在返回两位（22），并拒绝四位完整年份
  return parseList(value).map((item) => normalizeYear(item));
}

/** `<说明=url>` 或纯 url。 */
export function parseLink(value: string): ActivityLink {
  const index = value.indexOf("=");
  if (index > 0 && !value.slice(0, index).includes(":")) {
    const label = value.slice(0, index).trim();
    const url = value.slice(index + 1).trim();
    if (label.length > 0 && /^https?:\/\//u.test(url)) {
      return { label, url };
    }
  }
  if (!/^https?:\/\//u.test(value)) {
    throw new Error("链接必须以 http:// 或 https:// 开头");
  }
  return { label: "活动链接", url: value };
}

export function parseLinks(value: string): ActivityLink[] {
  return parseList(value).map((item) => parseLink(item));
}

/**
 * 报名截止时间：接受 `MM-DD HH:mm`（默认当年）或 `YYYY-MM-DD HH:mm`。
 *
 * 只做最小解析，不做「已过去」校验：管理员可能就是想立刻截止（懒校验会在报名时拒绝）。
 */
export function parseCloseAt(value: string, label = "截止时间"): Date {
  const match =
    /^(?:(\d{4})[-/])?(\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})$/u.exec(
      value.trim(),
    );
  if (!match) {
    throw new Error(`${label}格式：MM-DD HH:mm（当天日期）或 YYYY-MM-DD HH:mm`);
  }
  const [, rawYear, rawMonth, rawDay, rawHour, rawMinute] = match;
  const now = new Date();
  const year = rawYear ? Number.parseInt(rawYear, 10) : now.getFullYear();
  const date = new Date(
    year,
    Number.parseInt(rawMonth!, 10) - 1,
    Number.parseInt(rawDay!, 10),
    Number.parseInt(rawHour!, 10),
    Number.parseInt(rawMinute!, 10),
  );
  if (Number.isNaN(date.getTime())) {
    throw new Error("截止时间不合法");
  }
  return date;
}

/** 活动开始时间：写法同截止时间，但不收已经过去的时间（多半是跨年忘了写年份）。 */
export function parseStartAt(value: string): Date {
  const date = parseCloseAt(value, "开始时间");
  if (date.getTime() <= Date.now()) {
    throw new Error("开始时间已过；如为明年的活动，请填写年份，例如 2027-01-05 19:00");
  }
  return date;
}

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
/** 提前提醒的范围：扫描精度是分钟级，太短没意义；太长多半是填错。 */
const LEAD_MIN_MINUTES = 5;
const LEAD_MAX_MINUTES = 7 * MINUTES_PER_DAY;

/** 提前多久：`30分钟` / `30m` / `2小时` / `2h` / `1天` / `1d`，只写数字按分钟算。 */
export function parseLeadMinutes(value: string): number {
  const match = /^(\d{1,5})\s*(分钟|分|m|min|小时|时|h|天|日|d)?$/iu.exec(value.trim());
  if (!match) {
    throw new Error("提前时间的格式为 30分钟、2小时 或 1天");
  }
  const unit = (match[2] ?? "m").toLowerCase();
  const scale = ["天", "日", "d"].includes(unit)
    ? MINUTES_PER_DAY
    : ["小时", "时", "h"].includes(unit)
      ? MINUTES_PER_HOUR
      : 1;
  const minutes = Number.parseInt(match[1]!, 10) * scale;
  if (minutes < LEAD_MIN_MINUTES || minutes > LEAD_MAX_MINUTES) {
    throw new Error("提前时间须在 5 分钟到 7 天之间");
  }
  return minutes;
}

/** 分钟数写成「30 分钟」「2 小时」「1 天」。 */
export function formatLead(minutes: number): string {
  if (minutes % MINUTES_PER_DAY === 0) {
    return `${minutes / MINUTES_PER_DAY} 天`;
  }
  return minutes % MINUTES_PER_HOUR === 0
    ? `${minutes / MINUTES_PER_HOUR} 小时`
    : `${minutes} 分钟`;
}

/** 名单卡页码：`/activity signups #码 [+页码] [full]`。 */
export function parseSignupPage(parts: readonly string[]): number {
  for (const part of parts.slice(3)) {
    const token = /^\+(\d+)$/u.exec(part);
    if (token) {
      return Number.parseInt(token[1]!, 10) || 1;
    }
  }
  const bare = parts[3];
  if (bare && /^\d+$/u.test(bare)) {
    return Number.parseInt(bare, 10) || 1;
  }
  return 1;
}
