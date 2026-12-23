<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";
import { RouterLink } from "vue-router";

import {
  adminApi,
  type AdminApiActivityItem,
  type AdminApiAppealItem,
  type AdminApiHealthView,
  type AdminApiPendingItem,
  type AdminApiTasksView,
} from "@/api/admin";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useTask } from "@/composables/useTask";
import { look } from "@/lib/theme";
import { appealScopes, useQueueStore } from "@/stores/queue";
import { GROUP_ADMIN_LEVEL, MODERATOR_LEVEL, useSessionStore } from "@/stores/session";
import AppealDecision from "@/views/appeals/AppealDecision.vue";
import AccountBlocks from "@/views/dashboard/AccountBlocks.vue";
import AppealBlock from "@/views/dashboard/AppealBlock.vue";
import DashBlock from "@/views/dashboard/DashBlock.vue";
import JoinBlock from "@/views/dashboard/JoinBlock.vue";
import KpiStrip, { type Kpi } from "@/views/dashboard/KpiStrip.vue";
import WeekBlock, { type DayCount } from "@/views/dashboard/WeekBlock.vue";
import JoinDecision from "@/views/pending/JoinDecision.vue";

/**
 * 工作台：进来先看到「有什么等我处理」，当场就能处理；再看活动、平台状况和自己的权限。
 *
 * 两种外观内容一样、摆法不同：浅蓝卡片先给一排数字；黑白双栏把待办全放左边，快超时的申诉在最前。
 * 只用各页已有的接口拼起来；某一块拉不到只影响那一块，在标题下说明原因。
 */
const PREVIEW = 6;

const session = useSessionStore();
const queue = useQueueStore();

const groups = computed(() => session.identity?.permissions?.groups ?? []);
const canReview = computed(
  () =>
    session.isSuperAdmin ||
    groups.value.some((group) => group.level >= MODERATOR_LEVEL),
);

const joins = ref<AdminApiPendingItem[] | null>(null);
const joinsError = ref("");
const joinsTask = useTask((text) => (joinsError.value = text));

const appeals = ref<AdminApiAppealItem[] | null>(null);
const appealsError = ref("");
const appealsTask = useTask((text) => (appealsError.value = text));

const activities = ref<AdminApiActivityItem[] | null>(null);
const openActivities = ref<number | null>(null);
const activitiesError = ref("");
const activitiesTask = useTask((text) => (activitiesError.value = text));

const week = ref<DayCount[] | null>(null);
const weekError = ref("");
const weekTask = useTask((text) => (weekError.value = text));
/** 报表要群管理员（130）；平台超管不带群看全量，其余人把自己管的群加起来。 */
const reportScopes = computed((): Array<string | undefined> =>
  session.isSuperAdmin
    ? [undefined]
    : groups.value
        .map((group) => group.groupId)
        .filter((groupId) => session.levelIn(groupId) >= GROUP_ADMIN_LEVEL),
);

const health = ref<AdminApiHealthView | null>(null);
const tasks = ref<AdminApiTasksView | null>(null);
const platformError = ref("");
const platformTask = useTask((text) => (platformError.value = text));

function loadTodos(): void {
  joinsError.value = appealsError.value = "";
  void joinsTask.run(async () => {
    const view = await adminApi.pending({ page: 1, pageSize: PREVIEW });
    joins.value = view.items;
    queue.joins = view.total;
  });
  void appealsTask.run(async () => {
    const views = await Promise.all(
      appealScopes().map((group) => adminApi.appeals({ group, status: "pending" })),
    );
    // 快超时的排前面：超时会自动转派给别人
    appeals.value = views
      .flatMap((view) => view.items)
      .sort((a, b) => (a.holdRemainingMinutes ?? 0) - (b.holdRemainingMinutes ?? 0));
    queue.appeals = views.reduce((sum, view) => sum + view.pendingCount, 0);
  });
}

function load(): void {
  activitiesError.value = weekError.value = platformError.value = "";
  loadTodos();
  void activitiesTask.run(async () => {
    const view = await adminApi.activities({ page: 1, pageSize: PREVIEW, status: "open" });
    activities.value = view.items;
    openActivities.value = view.total;
  });
  if (reportScopes.value.length > 0) {
    void weekTask.run(async () => {
      const views = await Promise.all(
        reportScopes.value.map((group) => adminApi.reports({ group, days: 7 })),
      );
      const byDate = new Map<string, number>();
      for (const point of views.flatMap((view) => view.daily ?? [])) {
        byDate.set(point.date, (byDate.get(point.date) ?? 0) + point.events);
      }
      week.value = [...byDate].sort().map(([date, events]) => ({ date, events }));
    });
  }
  if (session.isSuperAdmin) {
    void platformTask.run(async () => {
      [health.value, tasks.value] = await Promise.all([adminApi.health(), adminApi.tasks()]);
    });
  }
}

// 不等整页画完再去取：请求和第一次渲染同时进行
if (canReview.value) {
  load();
}

/** 标题就是结论：有几件事等着；还没数出来时先不下结论。 */
const headline = computed((): string => {
  if (!canReview.value || joins.value === null || appeals.value === null) {
    return "";
  }
  const total = queue.joins + queue.appeals + queue.feedback;
  return total > 0 ? `${total} 件事等你处理` : "现在没有等你处理的事";
});
const overdue = computed(() => (appeals.value ?? []).filter((item) => item.overdue).length);
const summary = computed(() =>
  [
    overdue.value > 0 ? `先看申诉：有 ${overdue.value} 条已经超时，会转给别的审核员。` : "",
    look.value === "sky" && queue.feedback > 0 ? `另有 ${queue.feedback} 条举报和意见。` : "",
  ].join(""),
);

const kpis = computed((): Kpi[] => [
  {
    icon: "newcomer",
    label: "待审批申请",
    to: { name: "pending" },
    value: joins.value === null ? null : queue.joins,
    colors: ["#3f9cf5", "#0f62d6"],
  },
  {
    icon: "appeal",
    label: "待复核申诉",
    to: { name: "appeals" },
    value: appeals.value === null ? null : queue.appeals,
    colors: ["#ef7f57", "#c94a22"],
  },
  {
    icon: "feedback",
    label: "举报意见",
    to: { name: "feedback" },
    value: queue.feedback,
    colors: ["#ea6490", "#c4356a"],
  },
  {
    icon: "enrolling",
    label: "报名中的活动",
    to: { name: "activities", query: { status: "open" } },
    value: openActivities.value,
    colors: ["#9676f0", "#6a42d8"],
  },
  // 报表要群管理员：审核员点进去什么都看不了，不放这一格
  ...(reportScopes.value.length > 0
    ? [
        {
          icon: "done",
          label: "近 7 天处理",
          to: { name: "reports" },
          value: week.value?.reduce((sum, day) => sum + day.events, 0) ?? null,
          colors: ["#22a78c", "#0b7a64"],
        } as const,
      ]
    : []),
]);

// —— 当场处理：弹窗与各自的页面共用；回执和失败原因显示在页面顶部
const joinDecision = useTemplateRef<InstanceType<typeof JoinDecision>>("joinDecision");
const appealDecision = useTemplateRef<InstanceType<typeof AppealDecision>>("appealDecision");
const notice = ref("");
const actionError = ref("");

function onDone(message: string): void {
  notice.value = message;
  actionError.value = "";
  loadTodos();
}

/** 名额进度；不限名额时没有进度条。 */
function fillPercent(item: AdminApiActivityItem): string {
  return `${Math.min(100, Math.round((item.registered / (item.capacity || 1)) * 100))}%`;
}

const platform = computed(() => ({
  health: health.value,
  tasks: tasks.value,
  error: platformError.value,
}));
</script>

<template>
  <section>
    <PageHead :title="look === 'sky' && headline ? headline : '工作台'" :sub="look === 'sky' ? summary : ''">
      <RefreshButton v-if="canReview" :busy="joinsTask.pending.value" @click="load" />
    </PageHead>
    <header v-if="look === 'mono' && headline" class="mb-6">
      <h2 class="text-[28px] font-bold leading-tight tracking-tight">{{ headline }}</h2>
      <p v-if="summary" class="mt-1 text-muted">{{ summary }}</p>
      <p v-if="queue.feedback > 0" class="mt-1 text-muted">
        另有 {{ queue.feedback }} 条举报和意见，<RouterLink :to="{ name: 'feedback' }">去处理</RouterLink>。
      </p>
    </header>

    <PageFeedback :error="actionError" :notice="notice" />

    <p v-if="!canReview" class="panel placeholder mb-[18px]">
      你在任何群里都还没有审核员（120）权限，所以这里没有要处理的事。
      请让群超管给你授权后重新登录。
    </p>
    <KpiStrip v-else-if="look === 'sky'" :items="kpis" class="mb-[18px]" />

    <div class="dash" :class="{ single: !canReview }">
      <div v-if="canReview" class="stack">
        <AppealBlock
          v-if="look === 'mono'"
          :items="appeals?.slice(0, PREVIEW) ?? null"
          :error="appealsError"
          @approve="(item) => appealDecision?.approve(item)"
          @reject="(item) => appealDecision?.reject(item)"
        />
        <JoinBlock
          :items="joins"
          :error="joinsError"
          @approve="(item) => joinDecision?.approve(item)"
          @reject="(item) => joinDecision?.reject(item)"
        />
        <!-- 浅蓝卡片的右栏已经有三块，这两块放左边，两栏差不多高 -->
        <AccountBlocks v-if="look === 'sky'" class="columns account" v-bind="platform" />
      </div>

      <div class="stack">
        <template v-if="canReview">
          <AppealBlock
            v-if="look === 'sky'"
            narrow
            :items="appeals?.slice(0, 3) ?? null"
            :error="appealsError"
            @approve="(item) => appealDecision?.approve(item)"
            @reject="(item) => appealDecision?.reject(item)"
          />
          <DashBlock
            title="报名中的活动"
            to="activities"
            link="全部活动"
            :error="activitiesError"
            :loading="activities === null"
            :empty="activities?.length === 0 ? '现在没有开放报名的活动。' : undefined"
          >
            <ul class="grid gap-3.5 pt-1.5">
              <li v-for="item in activities ?? []" :key="item.activityId">
                <p class="flex justify-between gap-3">
                  <span class="truncate font-semibold">{{ item.title }}</span>
                  <span class="whitespace-nowrap tabular-nums text-muted">
                    {{ item.registered }}{{ item.capacity ? ` / ${item.capacity}` : "" }} 人
                  </span>
                </p>
                <div v-if="item.capacity" class="meter mt-1.5">
                  <span :style="{ width: fillPercent(item) }" />
                </div>
              </li>
            </ul>
          </DashBlock>
          <WeekBlock v-if="reportScopes.length > 0" :days="week" :error="weekError" />
        </template>
        <AccountBlocks v-if="look === 'mono' || !canReview" class="stack account" v-bind="platform" />
      </div>
    </div>

    <JoinDecision
      ref="joinDecision"
      :error="actionError"
      @done="onDone"
      @failed="(text) => (actionError = text)"
    />
    <AppealDecision
      ref="appealDecision"
      :error="actionError"
      @done="onDone"
      @failed="(text) => (actionError = text)"
    />
  </section>
</template>

<style scoped>
.dash {
  display: grid;
  grid-template-columns: minmax(0, 8fr) minmax(0, 5fr);
  align-items: start;
  gap: 18px;
}

.dash.single {
  grid-template-columns: minmax(0, 1fr);
}

:root[data-look="mono"] .dash {
  gap: 36px;
}

:root[data-look="mono"] .dash .stack {
  gap: 24px;
}

@media (max-width: 1080px) {
  /* 改成一列时左右两栏拆开重排：先待办，运行状态和自己的权限放最后 */
  .dash,
  .dash.single {
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }

  .dash > .stack {
    display: contents;
  }

  .account {
    order: 1;
  }
}
</style>
