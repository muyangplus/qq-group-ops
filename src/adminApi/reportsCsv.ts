import { renderCsv } from "../modules/audit/export.js";
import type { AdminApiReportsView } from "./reports.js";

/**
 * 报表 CSV：**长表**（`section,metric,bucket,group,value`），页面上的每一块都能从这里还原。
 *
 * - 默认（脱敏）：群只出展示标签（群号 / 短码），不含内部群 ID；
 * - `full=1`（平台 240）：多一列 `group_id`（内部群 ID），便于脚本 join 回库。
 */
export function buildReportsCsv(
  view: AdminApiReportsView,
  options: { full: boolean },
): string {
  const scopeLabel =
    view.group?.label ?? (options.full ? "all" : "（全量）");
  const headers = options.full
    ? ["section", "metric", "bucket", "group", "group_id", "value"]
    : ["section", "metric", "bucket", "group", "value"];
  const rows: string[][] = [];
  const scopeId = view.group?.officialId ?? "";
  const push = (
    section: string,
    metric: string,
    bucket: string,
    group: string,
    groupId: string,
    value: number | string,
  ): void => {
    rows.push(
      options.full
        ? [section, metric, bucket, group, groupId, String(value)]
        : [section, metric, bucket, group, String(value)],
    );
  };

  push("range", "days", "", scopeLabel, scopeId, view.range.days);
  push("range", "from", "", scopeLabel, scopeId, view.range.from);
  push("range", "to", "", scopeLabel, scopeId, view.range.to);
  for (const [metric, value] of [
    ["events", view.totals.events],
    ["approvals", view.totals.approvals],
    ["rejections", view.totals.rejections],
    ["expired", view.totals.expired],
    ["punishments", view.totals.punishments],
    ["registrations", view.totals.registrations],
    ["waitlist", view.totals.waitlist],
    ["deliveries", view.totals.deliveries],
    ["delivery_failed", view.totals.deliveryFailed],
    ["joined", view.totals.joined],
    ["left", view.totals.left],
    ["removed_by_bot", view.totals.removed],
    ["new_activities", view.totals.newActivities],
    ["open_activities", view.totals.openActivities],
  ] as const) {
    push("total", metric, "", scopeLabel, scopeId, value);
  }
  for (const point of view.daily) {
    for (const [metric, value] of [
      ["events", point.events],
      ["approvals", point.approvals],
      ["rejections", point.rejections],
      ["expired", point.expired],
      ["punishments", point.punishments],
      ["registrations", point.registrations],
      ["deliveries", point.deliveries],
      ["joined", point.joined],
      ["left", point.left],
    ] as const) {
      push("daily", metric, point.date, scopeLabel, scopeId, value);
    }
  }
  for (const row of view.groups) {
    for (const [metric, value] of [
      ["events", row.events],
      ["approvals", row.approvals],
      ["rejections", row.rejections],
      ["punishments", row.punishments],
      ["registrations", row.registrations],
      ["deliveries", row.deliveries],
      ["joined", row.joined],
      ["left", row.left],
    ] as const) {
      push("group", metric, "", row.group.label, row.groupId, value);
    }
  }
  for (const row of view.activities) {
    for (const [metric, value] of [
      ["registered", row.registered],
      ["registered_in_range", row.registeredInRange],
      ["waitlist", row.waitlist],
      ["capacity", row.capacity ?? ""],
      ["full", row.full ? 1 : 0],
    ] as const) {
      push(
        "activity",
        metric,
        `${row.code} ${row.title}`,
        scopeLabel,
        scopeId,
        value,
      );
    }
  }
  for (const [index, row] of view.handlers.people.entries()) {
    // 脱敏版不出 QQ号：短码在后台能反查到人，没有短码就只给序号
    const person = options.full
      ? row.user.label
      : (row.user.shortCode ?? `处理人 ${index + 1}`);
    for (const [metric, value] of [
      ["join_approved", row.joinApproved],
      ["join_rejected", row.joinRejected],
      ["join_average_seconds", row.joinAverageSeconds ?? ""],
      ["appeals", row.appeals],
      ["appeal_average_seconds", row.appealAverageSeconds ?? ""],
      ["sanctions", row.sanctions],
    ] as const) {
      push("handler", metric, person, scopeLabel, scopeId, value);
    }
  }
  return renderCsv(headers, rows);
}
