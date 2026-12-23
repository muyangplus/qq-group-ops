<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";

import { adminApi, type AdminApiPendingItem } from "@/api/admin";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import PersonLink from "@/components/PersonLink.vue";
import PersonLine from "@/components/PersonLine.vue";
import QueueBoard from "@/components/QueueBoard.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { useQuerySync } from "@/composables/useQuerySync";
import { useTask } from "@/composables/useTask";
import { entityLabel } from "@/lib/entity";
import { errorText } from "@/lib/errors";
import { formatAgo, formatDateTime } from "@/lib/format";
import { useQueueStore } from "@/stores/queue";
import { useScopeStore } from "@/stores/scope";
import {
  GROUP_ADMIN_LEVEL,
  MODERATOR_LEVEL,
  useSessionStore,
} from "@/stores/session";
import JoinBatch from "@/views/pending/JoinBatch.vue";
import JoinActions from "@/views/pending/JoinActions.vue";
import JoinDecision from "@/views/pending/JoinDecision.vue";
import LeftBefore from "@/views/pending/LeftBefore.vue";
import ListCheck from "@/views/pending/ListCheck.vue";

/**
 * 待审批入群申请（E2-c）。
 *
 * 口径与指令层一致（docs/ADMIN-API.md）：
 * - **列表**：服务端按「本群审核员 120 起」裁剪，前端再按群过滤；平台超管拿全量；
 * - **通过 / 拒绝**：要本群**群管理员 130**，前端据此禁用按钮（服务端仍会 403）；
 * - **同步官方队列**：`POST /api/join/sync` 是群维度的幂等写，本群 120 起，前端据此禁用；
 * - 两个动作都**二次确认**（`JoinDecision`，与工作台共用）；
 * - 勾选多条可以一次处理（`JoinBatch`），逐条提交、逐条显示结果。
 */

const session = useSessionStore();
const queue = useQueueStore();
const { groupIds, groupLabel } = useGroupScope();
/** 默认看全部群；在别的页选过群就接着看那个群。 */
const groupFilter = ref(useScopeStore().initial(groupIds.value, ""));

const { items, page, totalPages, loading, error, load, search, goto } =
  usePagedList<AdminApiPendingItem>({
    pageSize: 50,
    fetch: (paging) => adminApi.pending({ ...paging, group: groupFilter.value }),
  });

useQuerySync({ group: groupFilter, page }, { reload: load, allowed: { group: groupIds.value } });
onMounted(load);

const notice = ref("");

function fail(text: string): void {
  error.value = text;
}

/** 资料里填过的字段（学号已脱敏）；没填的直接跳过，姓名已经写在最上面。 */
function profileTags(item: AdminApiPendingItem): string[] {
  const profile = item.profile;
  return [profile?.className, profile?.college, profile?.year, profile?.studentId]
    .map((part) => part?.trim() ?? "")
    .filter((part) => part.length > 0);
}

/** 通过 / 拒绝要群管理员：快捷键也守同一条，不打开注定失败的弹窗。 */
function canDecide(item: AdminApiPendingItem): boolean {
  return session.levelIn(item.groupId) >= GROUP_ADMIN_LEVEL;
}

const decision = useTemplateRef<InstanceType<typeof JoinDecision>>("decision");

function approve(item: AdminApiPendingItem): void {
  if (canDecide(item)) {
    decision.value?.approve(item);
  }
}

function reject(item: AdminApiPendingItem): void {
  if (canDecide(item)) {
    decision.value?.reject(item);
  }
}

/** 勾选的申请：只能勾当前页里自己能处理的，处理完或翻页后自动去掉。 */
const picked = ref(new Set<string>());
const pickable = computed(() => items.value.filter(canDecide));
const pickedItems = computed(() =>
  pickable.value.filter((item) => picked.value.has(item.requestId)),
);
const allPicked = computed(
  () => pickable.value.length > 0 && pickedItems.value.length === pickable.value.length,
);
watch(pickable, () => {
  picked.value = new Set(pickedItems.value.map((item) => item.requestId));
});

function toggle(item: AdminApiPendingItem): void {
  const next = new Set(picked.value);
  if (!next.delete(item.requestId)) {
    next.add(item.requestId);
  }
  picked.value = next;
}

function toggleAll(): void {
  picked.value = new Set(allPicked.value ? [] : pickable.value.map((item) => item.requestId));
}

const batch = useTemplateRef<InstanceType<typeof JoinBatch>>("batch");

async function onDone(message: string): Promise<void> {
  notice.value = message;
  await load();
}

/** 同步官方队列是「本群 120 起的写」，界面按同一档位禁用（服务端仍会 403）。 */
function canSync(groupId: string): boolean {
  return session.levelIn(groupId) >= MODERATOR_LEVEL;
}

const { pending: syncing, run: runSync } = useTask(fail);

/** 要同步的群：选了群就只同步它；看的是「全部群」就把自己够格的群都同步一遍。 */
const syncTargets = computed(() =>
  (groupFilter.value === "" ? groupIds.value : [groupFilter.value]).filter(canSync),
);
const synced = ref(0);

/** 接口一次只收一个群，所以逐个来；有的群失败不耽误其余的，最后一起说明。 */
async function sync(): Promise<void> {
  const targets = syncTargets.value;
  synced.value = 0;
  notice.value = error.value = "";
  await runSync(async () => {
    const messages: string[] = [];
    const failures: string[] = [];
    for (const group of targets) {
      try {
        messages.push((await adminApi.syncJoinRequests(group)).message);
      } catch (cause) {
        const name = targets.length > 1 ? `群 ${groupLabel(group)}：` : "";
        failures.push(`${name}${errorText(cause)}`);
      }
      synced.value += 1;
    }
    void queue.refresh();
    await load();
    notice.value =
      targets.length === 1
        ? (messages[0] ?? "")
        : messages.length > 0
          ? `已从 QQ 同步 ${messages.length} 个群。`
          : "";
    if (failures.length > 0) {
      fail(failures.join("；"));
    }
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
      <!-- 同步是「本群 120 起」的写：一个够格的群都没有就点不了 -->
      <button
        type="button"
        class="link"
        :disabled="syncing || syncTargets.length === 0"
        :title="
          syncTargets.length > 0
            ? '从 QQ 拉一次最新的申请（重复点没有副作用）'
            : '需要该群的审核员（120）'
        "
        @click="sync"
      >
        {{
          !syncing
            ? "从 QQ 同步"
            : syncTargets.length > 1
              ? `同步中 ${synced}/${syncTargets.length}`
              : "同步中…"
        }}
      </button>
      <RefreshButton :busy="loading" @click="load" />
      <template #help>
        <p>查看需要本群审核员（120），通过或拒绝需要本群群管理员（130）。</p>
        <p>
          勾选多条后可以一起通过或拒绝，会先确认，再逐条提交并显示每条的结果。没成功的留在列表里，可以再试。
        </p>
        <p>「从 QQ 同步」会拉一次最新的申请：选了群只同步那个群，没选就把你管的群都同步一遍。</p>
        <p>
          资料里的学号只显示头尾几位；完整学号只在活动的完整名单里导出（需要群管理员，会记入审计）。
        </p>
      </template>
    </PageHead>

    <PageFeedback :error="error" :notice="notice" />

    <div v-if="items.length === 0 && !error" class="panel">
      <PageFeedback :loading="loading" empty empty-text="没有待审批的申请。" />
    </div>
    <div v-if="pickable.length > 1" class="filters picks" role="group" aria-label="批量处理">
      <label class="checkbox">
        <input
          type="checkbox"
          :checked="allPicked"
          :indeterminate="pickedItems.length > 0 && !allPicked"
          @change="toggleAll"
        />
        全选{{ totalPages > 1 ? "本页" : "" }}（{{ pickable.length }} 条）
      </label>
      <template v-if="pickedItems.length > 0">
        <button type="button" class="link danger" @click="batch?.reject(pickedItems)">
          拒绝 {{ pickedItems.length }} 条
        </button>
        <button type="button" @click="batch?.approve(pickedItems)">
          通过 {{ pickedItems.length }} 条
        </button>
      </template>
    </div>
    <QueueBoard
      v-if="items.length > 0"
      :items="items"
      :key-of="(item) => item.requestId"
      label="入群申请"
      @accept="approve"
      @reject="reject"
    >
      <template v-if="pickable.length > 1" #pick="{ item }">
        <label class="pick" :title="canDecide(item) ? '' : '需要该群的群管理员（130）'">
          <input
            type="checkbox"
            :checked="picked.has(item.requestId)"
            :disabled="!canDecide(item)"
            :aria-label="`选择 ${item.profile?.name || entityLabel(item.applicant, item.userId)} 的申请`"
            @change="toggle(item)"
          />
        </label>
      </template>
      <template #who="{ item, large }">
        <PersonLine
          :user-id="item.userId"
          :person="item.applicant"
          :name="item.profile?.name"
          :group-id="item.groupId"
          :group="item.group"
          :large="large"
        >
          <time :title="formatDateTime(item.createdAt)">{{ formatAgo(item.createdAt) }}</time>
        </PersonLine>
      </template>
      <template #text="{ item }">
        <span :class="{ hint: !item.reason }">{{ item.reason || "没有填写理由" }}</span>
      </template>
      <!-- 申请人资料：卡片里填过的字段（学号已脱敏），一项不落；空资料明说「没填资料」 -->
      <template #extra="{ item }">
        <p v-if="item.left || item.listCheck" class="mb-2 flex flex-wrap gap-2">
          <ListCheck :check="item.listCheck" />
          <LeftBefore :left="item.left" />
        </p>
        <ul class="chips">
          <li v-for="tag in profileTags(item)" :key="tag" class="chip">{{ tag }}</li>
          <li v-if="!item.profile" class="chip hint">没填资料</li>
        </ul>
        <p class="muted-text">
          <PersonLink :user-id="item.userId">看这个人以前的记录</PersonLink>
        </p>
      </template>
      <template #actions="{ item, keys }">
        <JoinActions :item="item" :keys="keys" @approve="approve(item)" @reject="reject(item)" />
      </template>
      <template #facts="{ item }">
        <dt>申请时间</dt>
        <dd>{{ formatDateTime(item.createdAt) }}</dd>
        <template v-if="item.left">
          <dt>上次离开</dt>
          <dd>
            {{ formatDateTime(item.left.at) }}，{{
              item.left.byBot ? "被机器人移出" : "QQ 不说明是自己退的还是被移出的"
            }}
          </dd>
        </template>
        <dt>申请短码</dt>
        <dd>{{ entityLabel(item.request, "—") }}</dd>
        <dt>申请 ID</dt>
        <dd class="mono">{{ item.requestId }}</dd>
        <dt>申请人 ID</dt>
        <dd class="mono">{{ item.userId }}</dd>
        <dt>群 ID</dt>
        <dd class="mono">{{ item.groupId }}</dd>
      </template>
    </QueueBoard>

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />

    <JoinDecision ref="decision" :error="error" @done="onDone" @failed="fail" />
    <JoinBatch ref="batch" @done="onDone" />
  </section>
</template>

<style scoped>
.picks {
  position: sticky;
  z-index: 5;
  top: 60px; /* 让开吸顶的标题行 */
  align-items: center;
  padding: 6px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
}

@media (max-width: 640px) {
  .picks {
    top: 8px;
  }
}

/* 手指点得准：点按范围比框本身大一圈 */
.pick {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin: 0 -6px 0 -9px;
}
</style>
