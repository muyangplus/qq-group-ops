<script setup lang="ts">
import { onMounted, ref } from "vue";

import { adminApi, type AdminApiPendingItem } from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { useTask } from "@/composables/useTask";
import { entityLabel } from "@/lib/entity";
import { formatAgo, formatDateTime } from "@/lib/format";
import { useQueueStore } from "@/stores/queue";
import { useScopeStore } from "@/stores/scope";
import {
  GROUP_ADMIN_LEVEL,
  MODERATOR_LEVEL,
  useSessionStore,
} from "@/stores/session";

/**
 * 待审批入群申请（E2-c）。
 *
 * 口径与指令层一致（docs/ADMIN-API.md）：
 * - **列表**：服务端按「本群审核员 120 起」裁剪，前端再按群过滤；平台超管拿全量；
 * - **通过 / 拒绝**：要本群**群管理员 130**，前端据此禁用按钮（服务端仍会 403）；
 * - **同步官方队列**：`POST /api/join/sync` 是群维度的幂等写，本群 120 起，前端据此禁用；
 * - 两个动作都**二次确认**；拒绝可以在弹窗里写自定义理由，留空 = 指令层同一份默认文案。
 */

const session = useSessionStore();
const queue = useQueueStore();
const { groupIds } = useGroupScope();
/** 默认看全部群；在别的页选过群就接着看那个群。 */
const groupFilter = ref(useScopeStore().initial(groupIds.value, ""));

const { items, page, totalPages, loading, error, load, search, goto } =
  usePagedList<AdminApiPendingItem>({
    pageSize: 20,
    fetch: (paging) => adminApi.pending({ ...paging, group: groupFilter.value }),
  });

onMounted(load);

const notice = ref("");

function fail(text: string): void {
  error.value = text;
}

/** 操作回执里也别再露 openid：优先绑定号 / 短码，退回 `userId`。 */
function applicantLabel(item: AdminApiPendingItem): string {
  return entityLabel(item.applicant, item.userId);
}

/**
 * 「申请人资料」列：后端只把填过的字段给出来，所以拼出来是「姓名 · 班级 · 学院 · 年级 · 学号」，
 * 缺的字段直接跳过；一个字段都没有时说明这人在资料卡里什么都没填。
 */
function profileText(item: AdminApiPendingItem): string {
  const profile = item.profile;
  if (!profile) {
    return "";
  }
  return [
    profile.name,
    profile.className,
    profile.college,
    profile.year,
    profile.studentId,
  ]
    .map((part) => part?.trim() ?? "")
    .filter((part) => part.length > 0)
    .join(" · ");
}

function canDecide(groupId: string): boolean {
  return session.levelIn(groupId) >= GROUP_ADMIN_LEVEL;
}

/** 同步官方队列是「本群 120 起的写」，界面按同一档位禁用（服务端仍会 403）。 */
function canSync(groupId: string): boolean {
  return session.levelIn(groupId) >= MODERATOR_LEVEL;
}

const { pending: syncing, run: runSync } = useTask(fail);

/** 同步是**群维度**的：没有「全部群」同步，所以必须先选一个具体群。 */
async function sync(): Promise<void> {
  const group = groupFilter.value;
  if (group === "") {
    fail("请先选择一个群：同步官方队列是群维度的，没有「全部群」同步。");
    return;
  }
  await runSync(async () => {
    const result = await adminApi.syncJoinRequests(group);
    notice.value = result.message;
    void queue.refresh();
    await load();
  });
}

/** 两个独立的弹窗目标：通过 / 拒绝各自一次确认，不共用状态。 */
const approveTarget = ref<AdminApiPendingItem | null>(null);
const rejectTarget = ref<AdminApiPendingItem | null>(null);
const rejectReason = ref("");
const { pending: busy, run: runDecision } = useTask(fail);

function openReject(item: AdminApiPendingItem): void {
  rejectTarget.value = item;
  rejectReason.value = "";
}

async function confirmApprove(): Promise<void> {
  const item = approveTarget.value;
  if (!item) {
    return;
  }
  await runDecision(async () => {
    const result = await adminApi.approveJoin(item.requestId);
    notice.value = `${result.message}（${applicantLabel(item)}）`;
    approveTarget.value = null;
    void queue.refresh();
    await load();
  });
}

async function confirmReject(): Promise<void> {
  const item = rejectTarget.value;
  if (!item) {
    return;
  }
  await runDecision(async () => {
    const result = await adminApi.rejectJoin(item.requestId, rejectReason.value);
    notice.value = `${result.message}（${applicantLabel(item)}）`;
    rejectTarget.value = null;
    void queue.refresh();
    await load();
  });
}
</script>

<template>
  <section>
    <PageHead title="入群审批" sub="等人工处理的入群申请。通过或拒绝后，结果会同步到 QQ。">
      <GroupSelect
        id="group-filter"
        v-model="groupFilter"
        :group-ids="groupIds"
        empty-label="全部群"
        @change="search"
      />
      <!-- 同步是群维度、不存在「全部群」：必须先选一个具体群，且本群要够 120 -->
      <button
        type="button"
        class="link"
        :disabled="syncing || groupFilter === '' || !canSync(groupFilter)"
        :title="
          groupFilter === ''
            ? '先选一个群，再从 QQ 拉取这个群的申请'
            : canSync(groupFilter)
              ? '从 QQ 拉一次最新的申请（重复点没有副作用）'
              : '需要该群的审核员（120）'
        "
        @click="sync"
      >
        {{ syncing ? "同步中…" : "从 QQ 同步" }}
      </button>
      <button type="button" class="link" :disabled="loading" @click="load">刷新</button>
      <template #help>
        <p>查看需要本群审核员（120），通过或拒绝需要本群群管理员（130）。</p>
        <p>「从 QQ 同步」会拉一次官方队列，一次只能同步一个群，所以要先选群。</p>
        <p>
          资料里的学号只显示头尾几位；完整学号只在活动的完整名单里导出（需要群管理员，会记入审计）。
        </p>
      </template>
    </PageHead>

    <PageFeedback :error="error" :notice="notice" />

    <div v-if="loading || items.length > 0 || !error" class="panel">
      <PageFeedback
        :loading="loading"
        :empty="items.length === 0 && !error"
        empty-text="没有待审批的申请。"
      />
      <ul v-if="items.length > 0" class="queue">
        <li v-for="item in items" :key="item.requestId" class="request">
          <div class="request-main">
            <p class="request-head">
              <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
              <EntityLabel class="strong" :entity="item.applicant" :fallback="item.userId" />
              <span class="hint">
                申请进群
                <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" />
              </span>
              <time class="hint" :title="formatDateTime(item.createdAt)">
                {{ formatAgo(item.createdAt) }}
              </time>
            </p>
            <p class="answer" :class="{ hint: !item.reason }">
              {{ item.reason || "没有填写理由" }}
            </p>
            <!-- 申请人资料：卡片里填过的字段（学号已脱敏），一列不落；空资料明说「未填写」 -->
            <p class="muted-text">资料：{{ profileText(item) || "未填写" }}</p>
          </div>
          <div class="request-actions">
            <button
              type="button"
              :disabled="!canDecide(item.groupId)"
              :title="canDecide(item.groupId) ? '' : '需要该群的群管理员（130）'"
              @click="approveTarget = item"
            >
              通过
            </button>
            <button
              type="button"
              class="link danger"
              :disabled="!canDecide(item.groupId)"
              :title="canDecide(item.groupId) ? '' : '需要该群的群管理员（130）'"
              @click="openReject(item)"
            >
              拒绝
            </button>
            <DetailFold title="申请详情">
              <dt>申请时间</dt>
              <dd>{{ formatDateTime(item.createdAt) }}</dd>
              <dt>申请短码</dt>
              <dd>{{ entityLabel(item.request, "—") }}</dd>
              <dt>申请 ID</dt>
              <dd class="mono">{{ item.requestId }}</dd>
              <dt>申请人 ID</dt>
              <dd class="mono">{{ item.userId }}</dd>
              <dt>群 ID</dt>
              <dd class="mono">{{ item.groupId }}</dd>
            </DetailFold>
          </div>
        </li>
      </ul>
    </div>

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />

    <ModalDialog
      :open="approveTarget !== null"
      title="通过入群申请？"
      :busy="busy"
      :error="error"
      confirm-text="确认通过"
      @close="approveTarget = null"
      @confirm="confirmApprove"
    >
      <p v-if="approveTarget">
        <EntityLabel :entity="approveTarget.applicant" :fallback="approveTarget.userId" />
        会加入群
        <EntityLabel :entity="approveTarget.group" :fallback="approveTarget.groupId" />。
      </p>
      <p class="muted-text">群里不会有提示。</p>
    </ModalDialog>

    <ModalDialog
      :open="rejectTarget !== null"
      title="拒绝入群申请？"
      :busy="busy"
      :error="error"
      confirm-text="确认拒绝"
      danger
      @close="rejectTarget = null"
      @confirm="confirmReject"
    >
      <p v-if="rejectTarget">
        拒绝
        <EntityLabel :entity="rejectTarget.applicant" :fallback="rejectTarget.userId" />
        加入群
        <EntityLabel :entity="rejectTarget.group" :fallback="rejectTarget.groupId" />。
      </p>
      <label for="reject-reason">拒绝理由（对方会看到；留空用默认文案）</label>
      <input
        id="reject-reason"
        v-model="rejectReason"
        type="text"
        maxlength="120"
        placeholder="例如：资料不完整，请补齐后重新申请"
      />
    </ModalDialog>
  </section>
</template>

<style scoped>
.request {
  display: flex;
  align-items: flex-start;
  gap: 24px;
}

.request-main {
  flex: 1;
  min-width: 0;
}

.request-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 10px;
}

.answer {
  margin: 4px 0;
  overflow-wrap: anywhere;
}

.request-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.request-actions .detail-fold {
  margin-left: 6px;
}

@media (max-width: 860px) {
  .request {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .request-actions > button {
    flex: 1;
  }

  .request-actions .detail-fold {
    padding: 0 10px;
  }
}
</style>
