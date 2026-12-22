/** 活动指令的用法文案与参数解析。 */

import { parseList } from "../../bot/commandKit.js";
import { ActivityStatus } from "../../kernel/enums.js";
import { normalizeYear } from "../profile/userProfiles.js";
import type { Activity, ActivityLink } from "./activity.js";

/** 活动列表卡的分组标题（报名中 / 草稿 / 已结束）。 */
export function listGroupOf(activity: Activity): "报名中" | "草稿" | "已结束" {
  if (activity.status === ActivityStatus.Open) {
    return "报名中";
  }
  return activity.status === ActivityStatus.Draft ? "草稿" : "已结束";
}

export const ACTIVITY_USAGE = [
  "用法：",
  "  /activity                                查看本群活动列表",
  "  /activity list <群号|#群短码>             查看指定群活动",
  "  /activity create <标题>                   创建活动（群管理员+；私信需先写群号）",
  "  /activity set <#活动短码> <字段> <值>       配置（标题/简介/名额/群号/链接/学院/年级限制）",
  "  /activity open <#活动短码>                 开放报名并把卡片发到所有绑定群",
  "  /activity close|/activity cancel <#活动短码>  关闭 / 取消活动",
  "  /activity bind <#活动短码> <群号|#群短码>   绑定发布/广播的目标群（可多个）",
  "  /activity unbind <#活动短码> <群号|#群短码> 解绑目标群",
  "  /activity join <#活动短码> [备注]           报名（需 /profile 完整；群里结果只私信）",
  "  /activity quit <#活动短码>                 取消报名（群里结果只私信）",
  "  /activity info <#活动短码>                 活动详情",
  "  /activity signups <#活动短码>              报名名单（群管理员/发布者）",
].join("\n");

/** 改到这些字段时，给已报名 + 候补私信一次变更通知（去重 + 每日封顶）。 */
export const ACTIVITY_NOTIFY_FIELDS = new Set([
  "title",
  "标题",
  "desc",
  "description",
  "描述",
  "capacity",
  "名额",
  "group",
  "群号",
  "link",
  "链接",
  "links",
  "链接列表",
  "closeat",
  "截止",
  "waitlistpromotion",
  "递补",
  "allowcolleges",
  "允许学院",
  "denycolleges",
  "禁止学院",
  "不允许学院",
  "allowyears",
  "允许年级",
  "denyyears",
  "禁止年级",
  "不允许年级",
]);

export const ACTIVITY_SET_USAGE = [
  "用法：/activity set <#活动短码> <字段> <值>",
  "字段（大小写不敏感，clear 清空）：",
  "  title <标题>                              活动标题",
  "  desc <简介>                               活动简介",
  "  capacity <人数>                            名额上限",
  "  group <群号>                               展示用活动群号",
  "  link <url> / link <说明=url>               追加一个链接（可多次）",
  "  links clear                               清空链接",
  "  allowColleges / denyColleges <学院列表>     学院白名单 / 黑名单",
  "  allowYears / denyYears <年级列表>           年级白名单 / 黑名单（22/23/…）",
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
