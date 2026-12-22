<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiReportDailyPoint,
  type AdminApiReportsView,
} from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useTask } from "@/composables/useTask";
import { formatDateTime } from "@/lib/format";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 统计报表（E5，非 AI 那半）。
 *
 * 四块口径（docs/DECISIONS.md 的 ADR-0059）**只用已有记录做聚合，不新增埋点**：
 * - **群活跃** = 每天「群内事件」合计（入群审批动作 + 处罚 + 活动报名 + 通知投递）——
 *   是**管理事件量**，不是发言量（库里没有消息计数表，也不为此加一张埋点表）；
 * - **审核量** = 入群审批结果（通过 / 拒绝 / 超时）；
 * - **活动报名** = 本期新增报名（与「当前报名数」分开），外加候补与满员；
 * - **通知投递** = 入群申请推送记录（成功 / 失败）。
 *
 * 门槛：平台超管 240 看全量（可不选群），其余人要选自己 ≥130 的群；
 * CSV 默认脱敏（群只出展示标签），带内部群 ID 的那份要 240。
 */
const session = useSessionStore();

const { groupsAt } = useGroupScope();
const manageableGroups = computed(() => groupsAt(GROUP_ADMIN_LEVEL));

const view = ref<AdminApiReportsView | null>(null);
const error = ref("");
/** 平台超管默认看全量；其他人必须选一个自己够 130 的群。 */
const groupFilter = ref(session.isSuperAdmin ? "" : (manageableGroups.value[0] ?? ""));
const DAY_OPTIONS = [7, 30, 90];
const days = ref(7);
/** 列表与 CSV 导出共用的筛选。 */
const filter = computed(() => ({
  group: groupFilter.value.length > 0 ? groupFilter.value : undefined,
  days: days.value,
}));

const { pending: loading, run } = useTask((text) => {
  error.value = text;
});

/** 日期列只出 `MM-DD`（年份在工具栏的范围里）。 */
function dayLabel(date: string): string {
  return date.slice(5);
}

async function load(): Promise<void> {
  if (!session.isSuperAdmin && groupFilter.value.length === 0) {
    view.value = null;
    error.value = "你名下没有达到群管理员（130）的群，看不了报表。";
    return;
  }
  await run(async () => {
    view.value = await adminApi.reports(filter.value);
    error.value = "";
  });
}

onMounted(load);

function exportUrl(full: boolean): string {
  return adminApi.reportsExportUrl({ ...filter.value, full });
}

/** 日序列里的最大值：给条形图当分母（没有数据时给 1，避免除 0）。 */
const dailyMax = computed(() =>
  Math.max(1, ...(view.value?.daily ?? []).map((point) => point.events)),
);

function barWidth(point: AdminApiReportDailyPoint): string {
  return `${Math.round((point.events / dailyMax.value) * 100)}%`;
}
</script>

<template>
  <section class="card">
    <h1>报表</h1>
    <p class="hint">
      口径：只用已有记录做聚合，不新增埋点。群活跃 = 入群审批动作 + 处罚 + 活动报名 +
      通知投递的每天合计（是管理事件量，不是发言量）；审核量看通过 / 拒绝 / 超时；
      活动报名把「本期新增」与「当前报名数」分开；投递是入群申请推送的成功 / 失败。
      详细定义见 <code>docs/DECISIONS.md</code> 的 ADR-0059。
    </p>

    <div class="toolbar">
      <span class="field">
        <label for="report-group">群</label>
        <GroupSelect
          id="report-group"
          v-model="groupFilter"
          :group-ids="manageableGroups"
          :empty-label="session.isSuperAdmin ? '（全部群 / 全量）' : undefined"
          @change="load"
        />
      </span>
      <span class="field">
        <label for="report-days">范围</label>
        <select id="report-days" v-model.number="days" @change="load">
          <option v-for="option in DAY_OPTIONS" :key="option" :value="option">
            近 {{ option }} 天
          </option>
        </select>
      </span>
      <button type="button" class="link" :disabled="loading" @click="load">刷新</button>
      <a class="button" :href="exportUrl(false)" title="脱敏长表：群只出展示标签">
        导出 CSV
      </a>
      <a
        v-if="session.isSuperAdmin"
        class="button"
        :href="exportUrl(true)"
        title="含内部群 ID 列（平台超管 240），便于脚本 join 回库"
      >
        导出完整 CSV
      </a>
      <span v-if="view" class="hint">
        {{ formatDateTime(view.range.from) }} → {{ formatDateTime(view.range.to) }} ·
        {{ view.range.days }} 天
      </span>
    </div>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="view === null"
    />

    <template v-if="view">
      <h2 class="section-title">群活跃</h2>
      <dl class="stats">
        <div>
          <dt>事件合计</dt>
          <dd>{{ view.totals.events }}</dd>
        </div>
        <div>
          <dt>审批动作</dt>
          <dd>{{ view.totals.approvals + view.totals.rejections + view.totals.expired }}</dd>
        </div>
        <div>
          <dt>处罚</dt>
          <dd>{{ view.totals.punishments }}</dd>
        </div>
        <div>
          <dt>活动报名</dt>
          <dd>{{ view.totals.registrations }}</dd>
        </div>
        <div>
          <dt>通知投递</dt>
          <dd>{{ view.totals.deliveries }}</dd>
        </div>
      </dl>

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>日期</th>
              <th class="num">合计</th>
              <th class="num">通过</th>
              <th class="num">拒绝</th>
              <th class="num">超时</th>
              <th class="num">处罚</th>
              <th class="num">报名</th>
              <th class="num">投递</th>
              <th>分布</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="point in view.daily" :key="point.date">
              <td class="nowrap">{{ dayLabel(point.date) }}</td>
              <td class="num">{{ point.events }}</td>
              <td class="num">{{ point.approvals }}</td>
              <td class="num">{{ point.rejections }}</td>
              <td class="num">{{ point.expired }}</td>
              <td class="num">{{ point.punishments }}</td>
              <td class="num">{{ point.registrations }}</td>
              <td class="num">{{ point.deliveries }}</td>
              <td>
                <span class="bar" :style="{ width: barWidth(point) }" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 class="section-title">审核量</h2>
      <dl class="stats">
        <div>
          <dt>通过</dt>
          <dd>{{ view.totals.approvals }}</dd>
        </div>
        <div>
          <dt>拒绝</dt>
          <dd>{{ view.totals.rejections }}</dd>
        </div>
        <div>
          <dt>超时过期</dt>
          <dd>{{ view.totals.expired }}</dd>
        </div>
      </dl>
      <p class="hint">
        待处理数不在这里：去「待审批」页看实时队列（报表只统计已落地的审批结果）。
      </p>

      <h2 class="section-title">活动报名</h2>
      <dl class="stats">
        <div>
          <dt>本期新增报名</dt>
          <dd>{{ view.totals.registrations }}</dd>
        </div>
        <div>
          <dt>当前候补</dt>
          <dd>{{ view.totals.waitlist }}</dd>
        </div>
        <div>
          <dt>本期新建活动</dt>
          <dd>{{ view.totals.newActivities }}</dd>
        </div>
        <div>
          <dt>报名中活动</dt>
          <dd>{{ view.totals.openActivities }}</dd>
        </div>
      </dl>
      <p v-if="view.activities.length === 0" class="hint">本期没有活动报名。</p>
      <div v-else class="table-wrap">
        <table class="table cards">
          <thead>
            <tr>
              <th>活动</th>
              <th>状态</th>
              <th>本期新增</th>
              <th>当前报名</th>
              <th>候补</th>
              <th>名额</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in view.activities" :key="row.code">
              <td data-label="活动">
                <code>{{ row.code }}</code>
                {{ row.title }}
              </td>
              <td data-label="状态"><StatusBadge kind="activity" :value="row.status" /></td>
              <td data-label="本期新增">{{ row.registeredInRange }}</td>
              <td data-label="当前报名">{{ row.registered }}</td>
              <td data-label="候补">{{ row.waitlist }}</td>
              <td data-label="名额">
                {{ row.capacity ?? "不限" }}
                <span v-if="row.full" class="badge">已满</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 class="section-title">通知投递</h2>
      <dl class="stats">
        <div>
          <dt>投递合计</dt>
          <dd>{{ view.totals.deliveries }}</dd>
        </div>
        <div>
          <dt>失败</dt>
          <dd>{{ view.totals.deliveryFailed }}</dd>
        </div>
      </dl>
      <p class="hint">
        失败明细（谁没收到、失败原因）在「投递」页；发不出去的降级说明也在那里。
      </p>

      <h2 class="section-title">按群</h2>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>群</th>
              <th class="num">事件合计</th>
              <th class="num">通过</th>
              <th class="num">拒绝</th>
              <th class="num">处罚</th>
              <th class="num">报名</th>
              <th class="num">投递</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in view.groups" :key="row.groupId">
              <td>
                <EntityLabel :entity="row.group" :fallback="row.groupId" />
              </td>
              <td class="num">{{ row.events }}</td>
              <td class="num">{{ row.approvals }}</td>
              <td class="num">{{ row.rejections }}</td>
              <td class="num">{{ row.punishments }}</td>
              <td class="num">{{ row.registrations }}</td>
              <td class="num">{{ row.deliveries }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<style scoped>
.bar {
  display: inline-block;
  min-width: 2px;
  height: 10px;
  border-radius: 999px;
  background: var(--accent, #3b82f6);
}
</style>
