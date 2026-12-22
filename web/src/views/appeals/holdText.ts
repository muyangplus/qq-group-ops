import type { AdminApiAppealItem } from "@/api/admin";

/**
 * 待处理申诉的时限：`overdue` 是后端算的权威口径（不是前端拿分钟数瞎猜），
 * 没超时就显示还剩几分钟，让人一眼知道什么时候会转给别人。
 */
export function holdText(item: AdminApiAppealItem): string {
  if (item.overdue) {
    return "已超时";
  }
  return item.holdRemainingMinutes === undefined
    ? ""
    : `还剩 ${item.holdRemainingMinutes} 分钟`;
}
