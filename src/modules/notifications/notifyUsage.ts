/** 通知订阅指令的用法文案与范围词。 */

import { normalize } from "../../bot/commandKit.js";

/** `/notify all on` 里的「全部群」写法。 */
export const NOTIFY_ALL_WORDS = new Set([
  "all",
  "global",
  "全部",
  "全局",
  "所有",
  "默认",
]);

export const NOTIFY_USAGE = [
  "用法：",
  "  /notify                   打开通知中心（话题 / 门槛 / 退订）",
  "  /notify test [话题]       给自己发一张该话题的测试卡片",
  "  /notify level            查看各话题门槛（仅全局超管）",
  "  /notify level <话题> <数值>  改某话题门槛（仅全局超管；-1 = 不限）",
  "",
  "订阅都在这张面板的按钮上完成（`入群 本群` / `处罚 全部` …），",
  "老的 `/notify on|off|all|<群>` 与 `/notify punish …` 已删除。",
].join("\n");

export const NOTIFY_PERMISSION_DENIED =
  "权限不足：入群审批需要群管理员或以上权限（推送与快捷按钮只发给能审批的人）。";

export function isAllScope(value: string | undefined): boolean {
  return NOTIFY_ALL_WORDS.has(normalize(value));
}
