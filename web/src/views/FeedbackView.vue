<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiFeedbackItem,
  type AdminApiFeedbackView,
} from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import PersonLink from "@/components/PersonLink.vue";
import QueueBoard from "@/components/QueueBoard.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope, useRequiredGroupFilter } from "@/composables/useGroupScope";
import { useQuerySync } from "@/composables/useQuerySync";
import { useTask } from "@/composables/useTask";
import { formatAgo, formatDateTime, orDash } from "@/lib/format";
import { useQueueStore } from "@/stores/queue";
import { GROUP_ADMIN_LEVEL, MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 举报和意见：成员私信提交，本群审核员（120）在这里处理。
 *
 * 提交人只有群管理员（130）以上看得到；针对自己的举报不会出现，都由服务端过滤。
 */
const session = useSessionStore();
const queue = useQueueStore();
const { groupIds } = useGroupScope();
const { groupFilter, ensureGroup } = useRequiredGroupFilter(
  MODERATOR_LEVEL,
  "当前账号在所有群中均无审核员（120）权限，无法查看举报与意见。",
);
const statusFilter = ref("pending");
const statusOptions = computed(() => [
  { value: "pending", label: "待处理", count: view.value?.pendingCount ?? 0 },
  { value: "done", label: "已处理" },
  { value: "dismissed", label: "不处理" },
  { value: "", label: "全部" },
]);

const view = ref<AdminApiFeedbackView | null>(null);
const items = computed(() => view.value?.items ?? []);
const error = ref("");
const notice = ref("");

const fail = (text: string): void => {
  error.value = text;
};
const { pending: loading, run: runLoad } = useTask(fail);
const { pending: busy, run: runWrite } = useTask(fail);

async function load(): Promise<void> {
  const blocked = ensureGroup();
  if (blocked !== undefined) {
    error.value = blocked;
    view.value = null;
    return;
  }
  await runLoad(async () => {
    view.value = await adminApi.feedback({
      group: groupFilter.value || undefined,
      status: statusFilter.value || undefined,
    });
    error.value = "";
  });
}

useQuerySync(
  { group: groupFilter, status: statusFilter },
  { reload: load, allowed: { group: groupIds.value } },
);
onMounted(load);

// —— 开关：选了具体的群才能改
const boxOpen = computed(() => view.value?.enabledGroups.includes(groupFilter.value) ?? false);
const canSwitch = computed(() => session.levelIn(groupFilter.value) >= GROUP_ADMIN_LEVEL);

async function toggleBox(): Promise<void> {
  await runWrite(async () => {
    const result = await adminApi.setFeedbackBox(groupFilter.value, !boxOpen.value);
    notice.value = result.message;
    await load();
  });
}

// —— 处理
const target = ref<{ item: AdminApiFeedbackItem; decision: "done" | "dismiss" } | null>(null);
const note = ref("");

function decide(item: AdminApiFeedbackItem, decision: "done" | "dismiss"): void {
  if (item.status === "pending") {
    note.value = "";
    notice.value = "";
    target.value = { item, decision };
  }
}

async function confirmDecision(): Promise<void> {
  const current = target.value;
  if (!current) {
    return;
  }
  await runWrite(async () => {
    const result = await adminApi.decideFeedback(
      current.item.code,
      current.decision,
      note.value.trim(),
    );
    target.value = null;
    notice.value = result.message;
    void queue.refresh();
    await load();
  });
}

const headline = (item: AdminApiFeedbackItem): string =>
  item.kind === "report" ? `举报 ${item.targetQq ?? ""}` : "意见";
</script>

<template>
  <section>
    <PageHead title="举报与意见" sub="成员通过私信机器人提交的举报与意见。处理后会私信通知提交人。">
      <GroupSelect
        id="feedback-group"
        v-model="groupFilter"
        :group-ids="groupIds"
        :empty-label="session.isSuperAdmin ? '全部群' : undefined"
        @change="load"
      />
      <RefreshButton :busy="loading" @click="load" />
      <template #help>
        <p>
          成员私信机器人发 <code>/举报 QQ号 经过</code> 或 <code>/意见 内容</code>。QQ号由提交人填写，机器人未核实。
        </p>
        <p>
          此处仅记录处理结果，<b>不会自动处罚</b>，如需处罚请另行操作。提交人信息仅群管理员和全局超管可见。
        </p>
        <p>
          针对当前账号的举报不会显示。被举报人未绑定 QQ号时无法识别；如其为审核员，仍可看到该举报。
        </p>
        <p>如需在有新举报时收到私信，请在机器人中使用 <code>/notify</code> 订阅「处罚与申诉」。</p>
      </template>
    </PageHead>

    <div v-if="view && groupFilter" id="feedback-box" class="panel pad box">
      <p>
        <span class="strong">该群的举报与意见箱：{{ boxOpen ? "已打开" : "已关闭" }}</span><br />
        <span class="muted-text">
          {{ boxOpen ? "机器人不会在群内发布通知，请自行告知成员提交方式。" : "启用后成员才能提交。" }}
        </span>
      </p>
      <button
        type="button"
        :class="{ link: boxOpen }"
        :disabled="!canSwitch || busy"
        :title="canSwitch ? '' : '需要本群群管理员（130）'"
        @click="toggleBox"
      >
        {{ boxOpen ? "关闭" : "打开" }}
      </button>
    </div>

    <div class="filters">
      <SegmentTabs v-model="statusFilter" label="状态" :options="statusOptions" @change="load" />
    </div>

    <PageFeedback
      :error="error"
      :notice="notice"
      :loading="loading"
      :empty="items.length === 0"
      :empty-text="statusFilter === 'pending' ? '没有待处理的举报与意见。' : '没有符合条件的举报与意见。'"
    />

    <QueueBoard
      v-if="items.length > 0"
      :items="items"
      :key-of="(item) => item.code"
      label="举报与意见"
      @accept="(item) => decide(item, 'done')"
      @reject="(item) => decide(item, 'dismiss')"
    >
      <template #who="{ item, large }">
        <span class="flex items-start gap-3">
          <span class="min-w-0 flex-1 leading-snug">
            <span class="block font-bold" :class="large ? 'text-[22px]' : 'text-[16px]'">
              {{ headline(item) }}
            </span>
            <span class="text-[13px] text-muted">
              群 <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" />
            </span>
          </span>
          <StatusBadge v-if="item.status !== 'pending'" kind="feedback" :value="item.status" />
          <span v-else class="text-[13px] leading-6 text-muted">{{ formatAgo(item.createdAt) }}</span>
        </span>
      </template>
      <template #text="{ item }">
        <span :class="{ hint: !item.content }">{{ item.content || "内容已应本人要求删除" }}</span>
      </template>
      <template #extra="{ item }">
        <div class="muted-text lines">
          <p v-if="item.target">
            被举报人：<EntityLabel :entity="item.target" :fallback="item.target.officialId" :details="false" />，<PersonLink
              :user-id="item.target.officialId"
            >全部记录</PersonLink>
          </p>
          <p v-else-if="item.targetQq">该 QQ号未绑定，无法查询相关记录。</p>
          <p v-if="item.submitter">
            提交人：<EntityLabel :entity="item.submitter" :fallback="item.submitter.officialId" :details="false" />
          </p>
          <p v-if="item.handler">
            由 <EntityLabel :entity="item.handler" :fallback="item.handler.officialId" :details="false" /> 处理
          </p>
        </div>
      </template>
      <template #actions="{ item, keys }">
        <template v-if="item.status === 'pending'">
          <button type="button" class="link" @click="decide(item, 'dismiss')">
            不处理<span v-if="keys" class="key">R</span>
          </button>
          <button type="button" @click="decide(item, 'done')">
            已处理<span v-if="keys" class="key">A</span>
          </button>
        </template>
      </template>
      <template #facts="{ item }">
        <dt>编号</dt>
        <dd class="mono">{{ item.code }}</dd>
        <dt>提交时间</dt>
        <dd>{{ formatDateTime(item.createdAt) }}</dd>
        <dt>处理时间</dt>
        <dd>{{ formatDateTime(item.handledAt) }}</dd>
        <dt>处理备注</dt>
        <dd>{{ orDash(item.note) }}</dd>
        <dt>群 ID</dt>
        <dd class="mono">{{ item.groupId }}</dd>
      </template>
    </QueueBoard>

    <ModalDialog
      :open="target !== null"
      :title="target?.decision === 'done' ? '标记为已处理？' : '标记为不处理？'"
      confirm-text="确认"
      :busy="busy"
      :error="error"
      @close="target = null"
      @confirm="confirmDecision"
    >
      <p>将私信通知提交人已处理完毕，不包含处理结果和处理人。此操作不会处罚任何人。</p>
      <label for="feedback-note">备注（选填，仅审核员可见）</label>
      <input id="feedback-note" v-model="note" type="text" maxlength="200" />
    </ModalDialog>
  </section>
</template>

<style scoped>
.box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 24px;
  margin-bottom: 16px;
}

.lines {
  display: grid;
  gap: 2px;
}
</style>
