<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { RouterLink } from "vue-router";

import {
  adminApi,
  type AdminApiActivityItem,
  type AdminApiAppealItem,
  type AdminApiHealthView,
  type AdminApiPendingItem,
  type AdminApiTasksView,
} from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import PageHead from "@/components/PageHead.vue";
import { useTask } from "@/composables/useTask";
import { formatAgo, formatDateTime, formatUptime } from "@/lib/format";
import { appealScopes, useQueueStore } from "@/stores/queue";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 工作台：进来先看到「有什么等我处理」，再看活动、平台状况和自己的权限。
 *
 * 只用各页已有的接口拼起来；某一块拉不到只影响那一块，在标题下说明原因。
 */
const PREVIEW = 5;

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
const activitiesError = ref("");
const activitiesTask = useTask((text) => (activitiesError.value = text));

const health = ref<AdminApiHealthView | null>(null);
const tasks = ref<AdminApiTasksView | null>(null);
const platformError = ref("");
const platformTask = useTask((text) => (platformError.value = text));

function load(): void {
  joinsError.value = appealsError.value = activitiesError.value = platformError.value = "";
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
  void activitiesTask.run(async () => {
    const view = await adminApi.activities({ page: 1, pageSize: PREVIEW, status: "open" });
    activities.value = view.items;
  });
  if (session.isSuperAdmin) {
    void platformTask.run(async () => {
      [health.value, tasks.value] = await Promise.all([adminApi.health(), adminApi.tasks()]);
    });
  }
}

onMounted(() => {
  if (canReview.value) {
    load();
  }
});

const summary = computed((): string => {
  if (!canReview.value) {
    return "";
  }
  if (joins.value === null || appeals.value === null) {
    return "";
  }
  const parts = [
    queue.joins > 0 ? `${queue.joins} 条入群申请` : "",
    queue.appeals > 0 ? `${queue.appeals} 条申诉` : "",
  ].filter((part) => part.length > 0);
  return parts.length > 0 ? `有 ${parts.join("、")}等你处理。` : "现在没有等你处理的事。";
});

function holdText(item: AdminApiAppealItem): string {
  if (item.overdue) {
    return "已超时";
  }
  return item.holdRemainingMinutes === undefined
    ? ""
    : `还剩 ${item.holdRemainingMinutes} 分钟`;
}

/** 名额进度；不限名额时没有进度条。 */
function fillPercent(item: AdminApiActivityItem): string {
  return `${Math.min(100, Math.round((item.registered / (item.capacity || 1)) * 100))}%`;
}

/** 平台上需要人看一眼的事；空 = 一切正常。 */
const platformIssues = computed((): string[] => {
  const view = health.value;
  if (!view) {
    return [];
  }
  const down = view.modules.filter((module) => module.state === "degraded");
  const deploy = tasks.value?.deploy;
  return [
    ...down.map((module) => `「${module.label}」已降级：${module.error ?? "原因未知"}`),
    view.queue.failures > 0 ? `写队列有 ${view.queue.failures} 条失败` : "",
    view.database.migrationIssues.length > 0
      ? `数据库迁移有 ${view.database.migrationIssues.length} 个问题`
      : "",
    deploy
      ? `v${deploy.targetVersion} 已就绪，计划 ${formatDateTime(deploy.deadlineAt)} 重启生效`
      : "",
  ].filter((text) => text.length > 0);
});

function levelName(level: number): string {
  if (level >= 140) {
    return "本群超管";
  }
  if (level >= 130) {
    return "群管理员";
  }
  return level >= MODERATOR_LEVEL ? "审核员" : "成员";
}
</script>

<template>
  <section>
    <PageHead title="工作台" :sub="summary">
      <button v-if="canReview" type="button" class="link" :disabled="joinsTask.pending.value" @click="load">
        刷新
      </button>
    </PageHead>

    <p v-if="!canReview" class="panel placeholder">
      你在任何群里都还没有审核员（120）权限，所以这里没有要处理的事。
      请让群超管给你授权后重新登录。
    </p>

    <div class="dash">
      <div v-if="canReview" class="stack">
        <section class="panel">
          <header class="block-head">
            <h2 class="panel-title">入群申请</h2>
            <span v-if="queue.joins" class="count">{{ queue.joins }}</span>
            <RouterLink :to="{ name: 'pending' }">去审批</RouterLink>
          </header>
          <p v-if="joinsError" class="error">{{ joinsError }}</p>
          <p v-else-if="joins === null" class="placeholder">加载中…</p>
          <p v-else-if="joins.length === 0" class="placeholder">没有待审批的申请。</p>
          <ul v-else class="queue">
            <li v-for="item in joins" :key="item.requestId">
              <div class="line">
                <EntityLabel
                  class="name"
                  :entity="item.applicant"
                  :fallback="item.userId"
                  :details="false"
                />
                <span class="hint">
                  申请进群
                  <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" />
                </span>
                <time class="time hint" :title="formatDateTime(item.createdAt)">
                  {{ formatAgo(item.createdAt) }}
                </time>
              </div>
              <p class="excerpt">{{ item.reason || "没有填写理由" }}</p>
            </li>
          </ul>
        </section>

        <section class="panel">
          <header class="block-head">
            <h2 class="panel-title">申诉</h2>
            <span v-if="queue.appeals" class="count">{{ queue.appeals }}</span>
            <RouterLink :to="{ name: 'appeals' }">去复核</RouterLink>
          </header>
          <p v-if="appealsError" class="error">{{ appealsError }}</p>
          <p v-else-if="appeals === null" class="placeholder">加载中…</p>
          <p v-else-if="appeals.length === 0" class="placeholder">没有待处理的申诉。</p>
          <ul v-else class="queue">
            <li v-for="item in appeals.slice(0, PREVIEW)" :key="item.appealId">
              <div class="line">
                <EntityLabel
                  class="name"
                  :entity="item.appellant"
                  :fallback="item.userId"
                  :details="false"
                />
                <span class="hint">
                  在
                  <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" />
                  的处罚
                </span>
                <span class="time" :class="item.overdue ? 'error' : 'hint'">{{ holdText(item) }}</span>
              </div>
              <p class="excerpt">{{ item.reason || "没有填写理由" }}</p>
            </li>
          </ul>
        </section>
      </div>

      <div class="stack">
        <section v-if="canReview" class="panel">
          <header class="block-head">
            <h2 class="panel-title">报名中的活动</h2>
            <RouterLink :to="{ name: 'activities' }">全部活动</RouterLink>
          </header>
          <p v-if="activitiesError" class="error">{{ activitiesError }}</p>
          <p v-else-if="activities === null" class="placeholder">加载中…</p>
          <p v-else-if="activities.length === 0" class="placeholder">现在没有开放报名的活动。</p>
          <ul v-else class="queue">
            <li v-for="item in activities" :key="item.activityId">
              <div class="line">
                <span class="name">{{ item.title }}</span>
                <span class="time hint">
                  {{ item.registered }}{{ item.capacity ? ` / ${item.capacity}` : "" }} 人
                </span>
              </div>
              <div v-if="item.capacity" class="meter">
                <span :style="{ width: fillPercent(item) }" />
              </div>
            </li>
          </ul>
        </section>

        <section v-if="session.isSuperAdmin" class="panel">
          <header class="block-head">
            <h2 class="panel-title">机器人运行</h2>
            <RouterLink :to="{ name: 'status' }">查看详情</RouterLink>
          </header>
          <p v-if="platformError" class="error">{{ platformError }}</p>
          <p v-else-if="health === null" class="placeholder">加载中…</p>
          <div v-else class="block-body">
            <p>
              v{{ health.process.runningVersion }}，已连续运行
              {{ formatUptime(health.process.uptimeMs) }}。
            </p>
            <p v-if="platformIssues.length === 0" class="hint">各模块正常。</p>
            <ul v-else class="issues">
              <li v-for="issue in platformIssues" :key="issue">{{ issue }}</li>
            </ul>
          </div>
        </section>

        <section class="panel">
          <header class="block-head">
            <h2 class="panel-title">我的权限</h2>
          </header>
          <dl class="facts block-body">
            <dt>账号</dt>
            <dd>
              <!-- 展示口径（E2-f）：正文出 QQ号 / 短码，完整 openid 收进「详情」 -->
              <EntityLabel
                :entity="session.identity?.user"
                :fallback="session.identity?.userId ?? '（未登录）'"
              />
            </dd>
            <template v-if="session.platformLevel">
              <dt>平台</dt>
              <dd>{{ session.isSuperAdmin ? "平台超管" : "平台角色" }}（{{ session.platformLevel }}）</dd>
            </template>
            <dt>群</dt>
            <dd>
              <span v-if="groups.length === 0" class="hint">没有任何群的管理权限</span>
              <ul v-else class="groups">
                <li v-for="group in groups" :key="group.groupId">
                  <EntityLabel :entity="group.group" :fallback="group.groupId" />
                  <span class="hint">{{ levelName(group.level) }}（{{ group.level }}）</span>
                </li>
              </ul>
            </dd>
          </dl>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dash {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  align-items: start;
  gap: 20px;
}

.dash > :only-child {
  grid-column: 1 / -1;
}

.block-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 13px 20px;
  border-bottom: 1px solid var(--line);
}

.block-head .count {
  margin: 0;
}

.block-head a {
  margin-left: auto;
}

.panel > p.error {
  margin: 14px 20px;
}

.block-body {
  padding: 14px 20px;
}

.queue > li {
  padding: 11px 20px;
}

.line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 8px;
}

.name {
  font-weight: 600;
}

.line .time {
  margin-left: auto;
}

.excerpt {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meter {
  height: 6px;
  margin-top: 6px;
  overflow: hidden;
  border-radius: 3px;
  background: var(--neutral-soft);
}

.meter span {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--brand-fill);
}

.issues {
  margin: 8px 0 0;
  padding-left: 18px;
  color: var(--warning);
}

.groups {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.groups li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 10px;
}

@media (max-width: 1080px) {
  .dash {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
