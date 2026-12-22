<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { adminApi, type AdminApiAppealItem } from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope, useRequiredGroupFilter } from "@/composables/useGroupScope";
import { useTask } from "@/composables/useTask";
import { formatDateTime, orDash } from "@/lib/format";
import { useQueueStore } from "@/stores/queue";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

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
const queue = useQueueStore();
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

onMounted(load);

/**
 * 复核按钮的启用口径：本群审核员 120（平台超管的平台档会折算进 `levelIn`）。
 * 真正能不能干由服务端判（不满足 403），这里只避免点出一个注定失败的请求。
 */
function canReview(item: AdminApiAppealItem): boolean {
  return session.levelIn(item.groupId) >= MODERATOR_LEVEL;
}

/**
 * 待处理行的时限：`overdue` 是后端算的权威口径（不是前端拿分钟数瞎猜），
 * 没超时就显示还剩几分钟，让人一眼知道轮转什么时候把它转给别人。
 */
function holdText(item: AdminApiAppealItem): string {
  if (item.overdue) {
    return "已超时";
  }
  return item.holdRemainingMinutes === undefined
    ? ""
    : `还剩 ${item.holdRemainingMinutes} 分钟`;
}

/** 通过 / 驳回各一个确认弹窗：驳回要填理由、通过不用，所以不共用状态。 */
const approveTarget = ref<AdminApiAppealItem | null>(null);
const rejectTarget = ref<AdminApiAppealItem | null>(null);
const rejectNote = ref("");
const { pending: busy, run: runDecision } = useTask(fail);

function openApprove(item: AdminApiAppealItem): void {
  notice.value = "";
  approveTarget.value = item;
}

function openReject(item: AdminApiAppealItem): void {
  notice.value = "";
  rejectNote.value = "";
  rejectTarget.value = item;
}

/** 提交复核；失败不关弹窗：错误留在页面上，用户可以直接重试或取消。 */
async function decide(
  item: AdminApiAppealItem,
  decision: "accept" | "reject",
  body: { note?: string } = {},
): Promise<void> {
  await runDecision(async () => {
    const response = await adminApi.decideAppeal(item.code, decision, body);
    notice.value = response.result.message;
    error.value = "";
    approveTarget.value = null;
    rejectTarget.value = null;
    void queue.refresh();
    await load();
  });
}

async function confirmApprove(): Promise<void> {
  if (approveTarget.value !== null) {
    await decide(approveTarget.value, "accept");
  }
}

/** 驳回理由可空：留空时由后端用「已驳回」，所以这里不拼默认文案。 */
async function confirmReject(): Promise<void> {
  if (rejectTarget.value !== null) {
    const note = rejectNote.value.trim();
    await decide(rejectTarget.value, "reject", note === "" ? {} : { note });
  }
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
      <button type="button" class="link" :disabled="loading" @click="load">刷新</button>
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

    <div v-if="items.length > 0" class="table-wrap fold">
      <table class="table cards">
        <thead>
          <tr>
            <th>申诉人</th>
            <th>理由</th>
            <th>处罚</th>
            <th>状态</th>
            <th class="end">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in items" :key="item.appealId">
            <td data-label="申诉人">
              <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
              <div>
                <EntityLabel
                  class="strong"
                  :entity="item.appellant"
                  :fallback="item.userId"
                  :details="false"
                />
                <div class="muted-text nowrap">{{ formatDateTime(item.createdAt) }}</div>
              </div>
            </td>
            <td data-label="理由" class="reason">{{ orDash(item.reason) }}</td>
            <td data-label="处罚" class="nowrap">
              <div>
                <code>{{ item.punishmentCode }}</code>
                <div class="muted-text">
                  群 <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" />
                </div>
              </div>
            </td>
            <td data-label="状态">
              <div>
                <StatusBadge kind="appeal" :value="item.status" />
                <!-- 超时是「该转派了」的唯一提示，用红色；其余待处理的给剩余分钟 -->
                <div v-if="item.status === 'pending'" class="muted-text" :class="{ error: item.overdue }">
                  {{ holdText(item) }}
                </div>
                <div v-else-if="item.reviewer" class="muted-text nowrap">
                  <EntityLabel
                    :entity="item.reviewer"
                    :fallback="item.reviewerId"
                    :details="false"
                  />
                  处理
                </div>
              </div>
            </td>
            <td class="ops">
              <div class="row-actions">
                <!-- 只有待处理的才有复核按钮：已处理的行不给（后端也会回「已经处理过了」） -->
                <template v-if="item.status === 'pending'">
                  <button
                    type="button"
                    :disabled="!canReview(item)"
                    :title="canReview(item) ? '撤销这条处罚' : '需要本群审核员（120）'"
                    @click="openApprove(item)"
                  >
                    通过
                  </button>
                  <button
                    type="button"
                    class="link danger"
                    :disabled="!canReview(item)"
                    :title="canReview(item) ? '维持处罚，理由会私信申诉人' : '需要本群审核员（120）'"
                    @click="openReject(item)"
                  >
                    驳回
                  </button>
                </template>
                <!-- 详情：内部 id / 处理备注 / 完整官方长码只在这里出现 -->
                <DetailFold title="申诉详情">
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
                </DetailFold>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 通过 = 撤销处罚：撤回与移出群不可逆，必须写进确认弹窗 -->
    <ModalDialog
      :open="approveTarget !== null"
      title="通过申诉，撤销处罚？"
      :busy="busy"
      :error="error"
      confirm-text="确认通过"
      @close="approveTarget = null"
      @confirm="confirmApprove"
    >
      <template v-if="approveTarget">
        <p>
          会撤销
          <EntityLabel
            class="strong"
            :entity="approveTarget.appellant"
            :fallback="approveTarget.userId"
            :details="false"
          />
          的处罚 <code>{{ approveTarget.punishmentCode }}</code>（逐项解除禁言、拉黑等），并私信告诉本人。
        </p>
        <p><b>撤回消息与移出群不可逆</b>，不会恢复。</p>
      </template>
    </ModalDialog>

    <!-- 驳回：理由可空（留空后端用「已驳回」），但一定会私信申诉人 -->
    <ModalDialog
      :open="rejectTarget !== null"
      title="驳回申诉？"
      :busy="busy"
      :error="error"
      confirm-text="确认驳回"
      danger
      @close="rejectTarget = null"
      @confirm="confirmReject"
    >
      <template v-if="rejectTarget">
        <p>
          <EntityLabel
            class="strong"
            :entity="rejectTarget.appellant"
            :fallback="rejectTarget.userId"
            :details="false"
          />
          的处罚 <code>{{ rejectTarget.punishmentCode }}</code> 会维持不变。
        </p>
        <label for="appeal-reject-note">驳回理由（会私信给对方；留空就写「已驳回」）</label>
        <input
          id="appeal-reject-note"
          v-model="rejectNote"
          type="text"
          maxlength="200"
          placeholder="例如：材料不完整，请补充后重新申诉"
        />
      </template>
    </ModalDialog>
  </section>
</template>
