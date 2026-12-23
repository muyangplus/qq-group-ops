import { defineStore } from "pinia";

import { adminApi } from "@/api/admin";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 等人处理的数量：导航上的角标与工作台共用。
 *
 * 拿不到就留着旧数字（或不显示角标）：它只是提醒，不该让页面报错。
 */
export const useQueueStore = defineStore("queue", {
  state: () => ({
    joins: 0,
    appeals: 0,
    feedback: 0,
  }),

  actions: {
    async refresh(): Promise<void> {
      const session = useSessionStore();
      if (!session.signedIn) {
        return;
      }
      const [joins, appeals, feedback] = await Promise.allSettled([
        adminApi.pending({ page: 1, pageSize: 1 }).then((view) => view.total),
        pendingAppeals(),
        pendingFeedback(),
      ]);
      if (joins.status === "fulfilled") {
        this.joins = joins.value ?? 0;
      }
      if (appeals.status === "fulfilled") {
        this.appeals = appeals.value;
      }
      if (feedback.status === "fulfilled") {
        this.feedback = feedback.value;
      }
    },
  },
});

/** 申诉接口只有平台超管能不带群查全量，其余人逐群加起来。 */
async function pendingAppeals(): Promise<number> {
  const counts = await Promise.all(
    appealScopes().map((group) => adminApi.appeals({ group, status: "pending" })),
  );
  return counts.reduce((sum, view) => sum + (view.pendingCount ?? 0), 0);
}

/** 举报和意见的取数口径与申诉相同。 */
async function pendingFeedback(): Promise<number> {
  const counts = await Promise.all(
    appealScopes().map((group) => adminApi.feedback({ group, status: "pending" })),
  );
  return counts.reduce((sum, view) => sum + (view.pendingCount ?? 0), 0);
}

/** 查申诉要发几次请求、各带哪个群（`undefined` = 全量）。 */
export function appealScopes(): Array<string | undefined> {
  const session = useSessionStore();
  if (session.isSuperAdmin) {
    return [undefined];
  }
  return (session.identity?.permissions?.groups ?? [])
    .map((group) => group.groupId)
    .filter((groupId) => session.levelIn(groupId) >= MODERATOR_LEVEL);
}
