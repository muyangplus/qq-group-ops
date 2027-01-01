<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { adminApi, type AdminApiReportsView } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useQuerySync } from "@/composables/useQuerySync";
import { useTask } from "@/composables/useTask";
import { durationText } from "@/lib/duration";
import { formatWhen } from "@/lib/format";
import { useScopeStore } from "@/stores/scope";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";
import DailyChart from "@/views/reports/DailyChart.vue";

/**
 * 统计报表（E5，非 AI 那半）。
 *
 * 口径见 docs/DECISIONS.md 的 ADR-0059，成员进出见 ADR-0088：
 * - **群活跃** = 每天「群内事件」合计（入群审批动作 + 处罚 + 活动报名 + 通知投递）——
 *   是**管理事件量**，不是发言量（库里没有消息计数表，也不为此加一张埋点表）；
 * - **审核量** = 入群审批结果（通过 / 拒绝 / 超时）；
 * - **活动报名** = 本期新增报名（与「当前报名数」分开），外加候补与满员；
 * - **通知投递** = 入群申请推送记录（成功 / 失败）；
 * - **成员进出** = QQ 通知的进群与离群次数，不算进群活跃；
 * - **审核员处理** = 每个人处理了多少、平均多久（ADR-0104），按名字排，不是排名。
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
const groupFilter = ref(
  useScopeStore().initial(
    manageableGroups.value,
    session.isSuperAdmin ? "" : (manageableGroups.value[0] ?? ""),
  ),
);
const DAY_OPTIONS = [7, 30, 90].map((value) => ({ value, label: `近 ${value} 天` }));
const days = ref(7);
/** 列表与 CSV 导出共用的筛选。 */
const filter = computed(() => ({
  group: groupFilter.value.length > 0 ? groupFilter.value : undefined,
  days: days.value,
}));

const { pending: loading, run } = useTask((text) => {
  error.value = text;
});

/** 日期列只出 `MM-DD`（年份在上面的时间范围里）。 */
function dayLabel(date: string): string {
  return date.slice(5);
}

/** 平均用时说到分钟就够了；没处理过给「—」。 */
function averageText(seconds: number | undefined): string {
  if (seconds === undefined) {
    return "—";
  }
  return seconds < 60 ? "不到 1 分钟" : durationText(Math.round(seconds / 60) * 60);
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

async function load(): Promise<void> {
  if (!session.isSuperAdmin && groupFilter.value.length === 0) {
    view.value = null;
    error.value = "当前账号没有具备群管理员（130）权限的群，无法查看报表。";
    return;
  }
  await run(async () => {
    view.value = await adminApi.reports(filter.value);
    error.value = "";
  });
}

useQuerySync({ group: groupFilter, days }, { reload: load, allowed: { group: manageableGroups.value } });
onMounted(load);

function exportUrl(full: boolean): string {
  return adminApi.reportsExportUrl({ ...filter.value, full });
}
</script>

<template>
  <section>
    <PageHead title="报表" sub="机器人的处理量统计，以及每日进群、离群人数。">
      <GroupSelect
        id="report-group"
        v-model="groupFilter"
        :group-ids="manageableGroups"
        :empty-label="session.isSuperAdmin ? '全部群' : undefined"
        @change="load"
      />
      <RefreshButton :busy="loading" @click="load" />
      <a class="button link" :href="exportUrl(false)" title="群仅显示群号或短码">导出 CSV</a>
      <a
        v-if="session.isSuperAdmin"
        class="button link"
        :href="exportUrl(true)"
        title="增加内部群 ID 列，便于与数据库对照"
      >
        导出完整 CSV
      </a>
      <template #help>
        <p>
          <b>群活跃</b>为每日入群审批、处罚、活动报名和通知投递的合计件数，不代表发言量（机器人不统计成员发言数）。
        </p>
        <p>审核量仅统计已有结果的申请；未处理的申请请在「入群审批」页查看。</p>
        <p>
          成员进出自安装支持该功能的版本起开始记录，机器人离线期间的进出不会补录。QQ 未提供离开原因，仅能区分由机器人移出的成员。
        </p>
        <p>
          <b>审核员处理</b>的平均用时，从机器人收到时起至处理完成，包括夜间和无人在线的时间。离线期间补收的申请自补收时起计算，用时会偏短。直接在 QQ 中处理的无法识别处理人，不计入统计。
        </p>
        <p>通过申诉会同时解除处罚，「申诉」和「处罚处置」各记一次。</p>
        <p>各项指标的详细定义见 <code>docs/DECISIONS.md</code> 的 ADR-0059、ADR-0088 和 ADR-0104。</p>
      </template>
    </PageHead>

    <div class="filters">
      <SegmentTabs v-model="days" label="时间范围" :options="DAY_OPTIONS" @change="load" />
      <span v-if="view" class="total">
        {{ formatWhen(view.range.from) }} 至 {{ formatWhen(view.range.to) }}
      </span>
    </div>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="view === null"
    />

    <template v-if="view">
      <section class="panel pad">
        <h2 class="panel-title">群活跃</h2>
        <dl class="stats summary">
          <div>
            <dt>事件合计</dt>
            <dd>{{ view.totals.events }}</dd>
          </div>
          <div>
            <dt>入群审批</dt>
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
        <DailyChart :points="view.daily" />
        <details class="daily">
          <summary>每日数据</summary>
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
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <section class="panel pad members">
        <h2 class="panel-title">成员进出</h2>
        <dl class="stats summary">
          <div>
            <dt>进群</dt>
            <dd>{{ view.totals.joined }}</dd>
          </div>
          <div>
            <dt>离群</dt>
            <dd>{{ view.totals.left }}</dd>
          </div>
          <div>
            <dt>其中机器人移出</dt>
            <dd>{{ view.totals.removed }}</dd>
          </div>
        </dl>
        <details class="daily">
          <summary>每日进出人数</summary>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>日期</th>
                  <th class="num">进群</th>
                  <th class="num">离群</th>
                  <th class="num">增减</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="point in view.daily" :key="point.date">
                  <td class="nowrap">{{ dayLabel(point.date) }}</td>
                  <td class="num">{{ point.joined }}</td>
                  <td class="num">{{ point.left }}</td>
                  <td class="num">{{ signed(point.joined - point.left) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <div class="columns even">
        <section class="panel pad">
          <h2 class="panel-title">审核量</h2>
          <dl class="stats summary">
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
        </section>
        <section class="panel pad">
          <h2 class="panel-title">通知投递</h2>
          <dl class="stats summary">
            <div>
              <dt>合计</dt>
              <dd>{{ view.totals.deliveries }}</dd>
            </div>
            <div>
              <dt>失败</dt>
              <dd :class="{ error: view.totals.deliveryFailed > 0 }">
                {{ view.totals.deliveryFailed }}
              </dd>
            </div>
          </dl>
          <p v-if="view.totals.deliveryFailed > 0" class="mt-3">
            <RouterLink :to="{ name: 'deliveries', query: { status: 'failed' } }">查看未送达记录</RouterLink>
          </p>
        </section>
      </div>

      <h2 class="section-title">审核员处理</h2>
      <p v-if="view.handlers.robot.joinApproved + view.handlers.robot.joinRejected > 0" class="hint">
        机器人按规则自动通过 {{ view.handlers.robot.joinApproved }} 个申请，拒绝
        {{ view.handlers.robot.joinRejected }} 个，不计入下方统计。
      </p>
      <p v-if="view.handlers.people.length === 0" class="hint handlers">
        该时段内无申请、申诉或处罚的处理记录。
      </p>
      <div v-else class="table-wrap fold handlers">
        <table class="table cards">
          <thead>
            <tr>
              <th>处理人</th>
              <th class="num">通过申请</th>
              <th class="num">拒绝申请</th>
              <th class="num">申请平均用时</th>
              <th class="num">申诉</th>
              <th class="num">申诉平均用时</th>
              <th class="num" title="解除处罚、修改禁言时长、移出群、拉黑">处罚处置</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in view.handlers.people" :key="row.userId">
              <td data-label="处理人">
                <EntityLabel avatar class="strong" :entity="row.user" :fallback="row.userId" />
              </td>
              <td data-label="通过申请" class="num">{{ row.joinApproved }}</td>
              <td data-label="拒绝申请" class="num">{{ row.joinRejected }}</td>
              <td data-label="申请平均用时" class="num">{{ averageText(row.joinAverageSeconds) }}</td>
              <td data-label="申诉" class="num">{{ row.appeals }}</td>
              <td data-label="申诉平均用时" class="num">
                {{ averageText(row.appealAverageSeconds) }}
              </td>
              <td data-label="处罚处置" class="num">{{ row.sanctions }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <section class="panel pad">
        <h2 class="panel-title">活动报名</h2>
        <dl class="stats summary">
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
      </section>
      <p v-if="view.activities.length === 0" class="hint activities">该时段内无活动报名。</p>
      <div v-else class="table-wrap fold activities">
        <table class="table cards">
          <thead>
            <tr>
              <th>活动</th>
              <th>状态</th>
              <th class="num">本期新增</th>
              <th class="num">当前报名</th>
              <th class="num">候补</th>
              <th class="num">名额</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in view.activities" :key="row.code">
              <td data-label="活动">
                <div>
                  <span class="strong">{{ row.title }}</span> <code>{{ row.code }}</code>
                </div>
              </td>
              <td data-label="状态"><StatusBadge kind="activity" :value="row.status" /></td>
              <td data-label="本期新增" class="num">{{ row.registeredInRange }}</td>
              <td data-label="当前报名" class="num">{{ row.registered }}</td>
              <td data-label="候补" class="num">{{ row.waitlist }}</td>
              <td data-label="名额" class="num">
                <div>
                  <span v-if="row.full" class="badge warning">已满</span>
                  {{ row.capacity ?? "不限" }}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 class="section-title">按群</h2>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>群</th>
              <th class="num">合计</th>
              <th class="num">通过</th>
              <th class="num">拒绝</th>
              <th class="num">处罚</th>
              <th class="num">报名</th>
              <th class="num">投递</th>
              <th class="num">进群</th>
              <th class="num">离群</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in view.groups" :key="row.groupId">
              <td><EntityLabel class="strong" :entity="row.group" :fallback="row.groupId" /></td>
              <td class="num">{{ row.events }}</td>
              <td class="num">{{ row.approvals }}</td>
              <td class="num">{{ row.rejections }}</td>
              <td class="num">{{ row.punishments }}</td>
              <td class="num">{{ row.registrations }}</td>
              <td class="num">{{ row.deliveries }}</td>
              <td class="num">{{ row.joined }}</td>
              <td class="num">{{ row.left }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<style scoped>
.summary {
  margin-top: 12px;
}

.daily {
  margin-top: 14px;
}

.daily summary {
  display: inline-block;
  color: var(--brand);
  cursor: pointer;
}

.members {
  margin-top: 14px;
}

.even {
  margin: 14px 0;
}

.activities {
  margin-top: 12px;
}

.handlers {
  margin: 8px 0 14px;
}
</style>
