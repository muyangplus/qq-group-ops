<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";

import { adminApi, type AdminApiAppealItem } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import PersonLink from "@/components/PersonLink.vue";
import PersonLine from "@/components/PersonLine.vue";
import QueueBoard from "@/components/QueueBoard.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope, useRequiredGroupFilter } from "@/composables/useGroupScope";
import { useQuerySync } from "@/composables/useQuerySync";
import { useTask } from "@/composables/useTask";
import { holdText } from "@/views/appeals/holdText";
import { formatAgo, formatDateTime, orDash } from "@/lib/format";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";
import AppealActions from "@/views/appeals/AppealActions.vue";
import AppealDecision from "@/views/appeals/AppealDecision.vue";
import AppealPunishment from "@/views/appeals/AppealPunishment.vue";

/**
 * 申诉队列（列表 + 复核）。
 *
 * 口径与 `/appeal list` 一致：平台超管 240 可以不选群看全量，
 * 其余人必须带本群审核员（120）的群；所以默认选中第一个够 120 的群。
 *
 * 复核（通过 / 驳回）与机器人里的 `/appeal` **同源**（同一个领域服务）：
 * 通过 = 撤销该处罚（逐项：解除禁言 / 解除拉黑等；撤回与移出群不可逆），
 * 两种结果都会私信申诉人。界面只按本群 120 禁用按钮，服务端仍会再判一次。
 */
const session = useSessionStore();
const { groupIds } = useGroupScope();
const { groupFilter, ensureGroup } = useRequiredGroupFilter(
  MODERATOR_LEVEL,
  "你在任何群里都没有审核员（120）权限，看不到申诉队列。",
);
/** 默认只看待处理的：进这一页多半是来复核的。 */
const statusFilter = ref("pending");
const statusOptions = computed(() => [
  { value: "pending", label: "待处理", count: pendingCount.value },
  { value: "accepted", label: "已通过" },
  { value: "rejected", label: "已驳回" },
  { value: "", label: "全部" },
]);

const items = ref<AdminApiAppealItem[]>([]);
const holdMinutes = ref(0);
const pendingCount = ref(0);
const error = ref("");
/** 复核成功回执（通过 / 驳回都走这里）。 */
const notice = ref("");

function fail(text: string): void {
  error.value = text;
}

const { pending: loading, run: runLoad } = useTask(fail);

async function load(): Promise<void> {
  const blocked = ensureGroup();
  if (blocked !== undefined) {
    error.value = blocked;
    items.value = [];
    pendingCount.value = 0;
    return;
  }
  await runLoad(async () => {
    const result = await adminApi.appeals({
      group: groupFilter.value || undefined,
      status: statusFilter.value || undefined,
    });
    items.value = result.items;
    holdMinutes.value = result.holdMinutes;
    pendingCount.value = result.pendingCount;
    error.value = "";
  });
}

useQuerySync(
  { group: groupFilter, status: statusFilter },
  { reload: load, allowed: { group: groupIds.value } },
);
onMounted(load);

const decision = useTemplateRef<InstanceType<typeof AppealDecision>>("decision");

/** 只有待处理、且够审核员的才能复核：快捷键也守同一条。 */
function canReview(item: AdminApiAppealItem): boolean {
  return item.status === "pending" && session.levelIn(item.groupId) >= MODERATOR_LEVEL;
}

function approve(item: AdminApiAppealItem): void {
  if (canReview(item)) {
    notice.value = "";
    decision.value?.approve(item);
  }
}

function reject(item: AdminApiAppealItem): void {
  if (canReview(item)) {
    notice.value = "";
    decision.value?.reject(item);
  }
}

async function onDone(message: string): Promise<void> {
  notice.value = message;
  error.value = "";
  await load();
}
</script>

<template>
  <section>
    <PageHead title="申诉" sub="被处罚的人觉得冤枉时提交的申诉。通过就撤销处罚，两种结果都会私信本人。">
      <GroupSelect
        id="appeal-group"
        v-model="groupFilter"
        :group-ids="groupIds"
        :empty-label="session.isSuperAdmin ? '全部群' : undefined"
        @change="load"
      />
      <RefreshButton :busy="loading" @click="load" />
      <template #help>
        <p>
          和在机器人里发 <code>/appeal</code> 复核效果一样。通过 = <b>撤销该处罚</b>，逐项解除禁言、拉黑等；
          已经撤回的消息和移出群没法恢复。
        </p>
        <p>{{ holdMinutes }} 分钟内没处理的申诉会自动转给其他审核员。</p>
      </template>
    </PageHead>

    <div class="filters">
      <SegmentTabs v-model="statusFilter" label="状态" :options="statusOptions" @change="load" />
    </div>

    <PageFeedback
      :error="error"
      :notice="notice"
      :loading="loading"
      :empty="items.length === 0"
      :empty-text="statusFilter === 'pending' ? '没有待处理的申诉。' : '没有符合条件的申诉。'"
    />

    <QueueBoard
      v-if="items.length > 0"
      :items="items"
      :key-of="(item) => item.appealId"
      label="申诉"
      @accept="approve"
      @reject="reject"
    >
      <template #who="{ item, large }">
        <PersonLine
          :user-id="item.userId"
          :person="item.appellant"
          :group-id="item.groupId"
          :group="item.group"
          :large="large"
        >
          <!-- 超时是「该转派了」的唯一提示，用红色；其余待处理的给剩余分钟 -->
          <span v-if="item.status === 'pending'" :class="{ 'error font-bold': item.overdue }">
            {{ holdText(item) }}
          </span>
          <StatusBadge v-else kind="appeal" :value="item.status" />
        </PersonLine>
      </template>
      <template #text="{ item }">
        <span :class="{ hint: !item.reason }">{{ item.reason || "没有填写理由" }}</span>
      </template>
      <template #extra="{ item }">
        <AppealPunishment :item="item" />
        <p class="muted-text">
          针对处罚 <code>{{ item.punishmentCode }}</code>，{{ formatAgo(item.createdAt) }}提交<template
            v-if="item.reviewer"
          >，由 <EntityLabel :entity="item.reviewer" :fallback="item.reviewerId" :details="false" /> 处理</template>。
          <PersonLink :user-id="item.userId">全部记录</PersonLink>
        </p>
      </template>
      <!-- 只有待处理的才有复核按钮：已处理的不给（后端也会回「已经处理过了」） -->
      <template #actions="{ item, keys }">
        <AppealActions
          v-if="item.status === 'pending'"
          :item="item"
          :keys="keys"
          @approve="approve(item)"
          @reject="reject(item)"
        />
      </template>
      <!-- 内部 id / 处理备注 / 完整官方长码只在这里出现 -->
      <template #facts="{ item }">
        <dt>提交时间</dt>
        <dd>{{ formatDateTime(item.createdAt) }}</dd>
        <dt>申诉短码</dt>
        <dd class="mono">{{ item.code }}</dd>
        <dt>处理备注</dt>
        <dd>{{ orDash(item.note) }}</dd>
        <dt>处理时间</dt>
        <dd>{{ formatDateTime(item.reviewedAt) }}</dd>
        <dt>申诉人 ID</dt>
        <dd class="mono">{{ item.userId }}</dd>
        <dt>处理人 ID</dt>
        <dd class="mono">{{ orDash(item.reviewerId) }}</dd>
        <dt>群 ID</dt>
        <dd class="mono">{{ item.groupId }}</dd>
        <dt>申诉 ID</dt>
        <dd class="mono">{{ item.appealId }}</dd>
        <dt>处罚 ID</dt>
        <dd class="mono">{{ item.punishmentId }}</dd>
      </template>
    </QueueBoard>

    <AppealDecision ref="decision" :error="error" @done="onDone" @failed="fail" />
  </section>
</template>
