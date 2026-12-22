import { renderCard } from "../../bot/cardTemplate.js";
import { viewButton } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { displayClock } from "../../kernel/timeFormat.js";
import { sumCounts, type DigestCounts } from "./digestCounts.js";
import type { DueDigest } from "./digestSchedule.js";

/** 逐群明细最多列这么多行，多的只报个数。 */
const GROUP_LINES_MAX = 8;

export interface DigestGroup {
  groupId: string;
  label: string;
  counts: DigestCounts;
}

/** 一张小结卡：先是合计，超过一个群再逐群列。 */
export function digestCard(
  { period, range }: DueDigest,
  groups: readonly DigestGroup[],
): RichMessage {
  const daily = period === "daily";
  const total = sumCounts(groups.map((group) => group.counts));
  const lastDay = dayLabel(new Date(range.to.getTime() - 1));
  const waiting = groups.filter((group) => group.counts.pendingJoins > 0);
  const only = groups.length === 1 ? groups[0] : undefined;
  const target = waiting.length === 1 ? waiting[0] : undefined;

  return renderCard({
    title: daily
      ? `每日小结 · ${lastDay}`
      : `每周小结 · ${dayLabel(range.from)}至${lastDay}`,
    lines: [
      ...(only ? [`**群**：${only.label}`] : []),
      `**现在待处理**：入群申请 ${total.pendingJoins} 条，申诉 ${total.pendingAppeals} 条`,
      `**${daily ? "昨天" : "上周"}新增**：处罚 ${total.punishments} 次，活动报名 ${total.registrations} 人次`,
      ...(only ? [] : groupLines(groups)),
    ],
    footer: [
      ...(waiting.length > 1 ? ["看某个群的申请：/pending <群号>"] : []),
      "没有内容的日子不会发。",
    ],
    ...(target
      ? {
          rows: [
            [viewButton("pending", "去审批", "pending", "view", target.groupId, 1)],
          ],
        }
      : {}),
  });
}

function groupLines(groups: readonly DigestGroup[]): string[] {
  const urgency = ({ counts }: DigestGroup): number =>
    counts.pendingJoins + counts.pendingAppeals;
  const sorted = [...groups].sort(
    (left, right) =>
      urgency(right) - urgency(left) || left.label.localeCompare(right.label),
  );
  const rest = sorted.length - GROUP_LINES_MAX;
  return [
    "",
    ...sorted
      .slice(0, GROUP_LINES_MAX)
      .map(({ label, counts }) => `- ${label}：${countsText(counts)}`),
    ...(rest > 0 ? [`- 另有 ${rest} 个群`] : []),
  ];
}

/** 逐群明细只写不为 0 的项。 */
function countsText(counts: DigestCounts): string {
  const items: [string, number][] = [
    ["待审批", counts.pendingJoins],
    ["待处理申诉", counts.pendingAppeals],
    ["处罚", counts.punishments],
    ["报名", counts.registrations],
  ];
  return items
    .filter(([, count]) => count > 0)
    .map(([name, count]) => `${name} ${count}`)
    .join("，");
}

/** `2026-12-21` → `12月21日`。 */
function dayLabel(date: Date): string {
  const [, month, day] = displayClock(date).date.split("-");
  return `${Number(month)}月${Number(day)}日`;
}
