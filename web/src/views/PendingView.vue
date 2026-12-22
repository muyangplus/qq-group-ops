<script setup lang="ts">
import { onMounted, ref } from "vue";

import { adminApi, type AdminApiPendingItem } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { useTask } from "@/composables/useTask";
import { entityLabel } from "@/lib/entity";
import { formatDateTime } from "@/lib/format";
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
const { groupIds } = useGroupScope();
const groupFilter = ref("");

const { items, total, page, totalPages, loading, error, load, search, goto } =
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
    await load();
  });
}
</script>

<template>
  <section class="card">
    <h1>待审批入群申请</h1>

    <div class="toolbar">
      <span class="field">
        <label for="group-filter">群</label>
        <GroupSelect
          id="group-filter"
          v-model="groupFilter"
          :group-ids="groupIds"
          empty-label="（我够权限的全部群）"
          @change="search"
        />
      </span>
      <button type="button" class="link" :disabled="loading" @click="load">
        刷新
      </button>
      <!-- 同步是群维度、不存在「全部群」：必须先选一个具体群，且本群要够 120 -->
      <button
        type="button"
        :disabled="syncing || groupFilter === '' || !canSync(groupFilter)"
        :title="
          groupFilter === ''
            ? '先选一个群：同步官方队列是群维度的'
            : canSync(groupFilter)
              ? '拉一次官方队列（幂等）'
              : '需要该群的审核员（120）'
        "
        @click="sync"
      >
        {{ syncing ? "同步中…" : "同步官方队列" }}
      </button>
      <span class="hint">共 {{ total }} 条</span>
    </div>

    <p class="hint">
      「申请人资料」里的学号是后端脱敏后的（保留头尾几位）；完整学号只在活动名单导出里给
      （<code>?full=1</code>，需本群群管理员并写审计）。
    </p>

    <PageFeedback
      :error="error"
      :notice="notice"
      :loading="loading"
      :empty="items.length === 0"
      empty-text="没有待审批的申请。"
    />

    <ul class="list">
      <li v-for="item in items" :key="item.requestId">
        <div class="row">
          <div class="row-main">
            <div class="row-title">
              <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
              <EntityLabel :entity="item.group" :fallback="item.groupId" />
              <span class="hint">{{ formatDateTime(item.createdAt) }}</span>
            </div>
            <div class="hint">
              申请人 <EntityLabel :entity="item.applicant" :fallback="item.userId" />
              <span v-if="item.reason"> · 理由：{{ item.reason }}</span>
              <span v-else> · 未填写理由</span>
            </div>
            <!-- 申请人资料：卡片里填过的字段（学号已脱敏），一列不落；空资料明说「未填写」 -->
            <div class="hint">
              资料：<span v-if="profileText(item)">{{ profileText(item) }}</span>
              <span v-else>未填写</span>
            </div>
            <div class="hint">
              申请 <EntityLabel :entity="item.request" :fallback="item.requestId" />
            </div>
          </div>
          <div class="row-actions">
            <button
              type="button"
              :disabled="!canDecide(item.groupId)"
              :title="canDecide(item.groupId) ? '通过' : '需要该群的群管理员（130）'"
              @click="approveTarget = item"
            >
              通过
            </button>
            <button
              type="button"
              class="danger"
              :disabled="!canDecide(item.groupId)"
              :title="canDecide(item.groupId) ? '拒绝' : '需要该群的群管理员（130）'"
              @click="openReject(item)"
            >
              拒绝
            </button>
          </div>
        </div>
      </li>
    </ul>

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
      <p v-if="approveTarget" class="hint">
        申请人 <EntityLabel :entity="approveTarget.applicant" :fallback="approveTarget.userId" /> · 群
        <EntityLabel :entity="approveTarget.group" :fallback="approveTarget.groupId" />
      </p>
      <p class="hint">
        会先调官方审批接口，成功后才改本地状态；群里没有任何回执。
      </p>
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
      <p v-if="rejectTarget" class="hint">
        申请人 <EntityLabel :entity="rejectTarget.applicant" :fallback="rejectTarget.userId" /> · 群
        <EntityLabel :entity="rejectTarget.group" :fallback="rejectTarget.groupId" />
      </p>
      <label for="reject-reason">拒绝理由（留空 = 用默认文案）</label>
      <input
        id="reject-reason"
        v-model="rejectReason"
        type="text"
        maxlength="120"
        placeholder="例如：资料不完整，请补齐后重新申请"
      />
      <p class="hint">
        理由会发给申请人（官方 <code>reject_reason</code> 是单行字段：换行会被压成一行、超过 120 字截断）。
      </p>
    </ModalDialog>
  </section>
</template>
