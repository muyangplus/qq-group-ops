<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";

import { adminApi, type AdminApiPendingItem } from "@/api/admin";
import { ApiError } from "@/api/client";
import EntityLabel from "@/components/EntityLabel.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { errorText } from "@/lib/errors";
import { useQueueStore } from "@/stores/queue";
import LeftBefore from "@/views/pending/LeftBefore.vue";
import ListCheck from "@/views/pending/ListCheck.vue";
import RejectReason from "@/views/pending/RejectReason.vue";

/**
 * 一次处理多条入群申请：先确认，再**逐条**提交，每条显示结果；一条失败不影响后面的。
 *
 * QQ 的审批接口一次只收一条，所以这里就是连续调用单条接口：权限、审计、
 * 「同一条只处理一次」都和单条审批一样。
 */
const emit = defineEmits<{ done: [message: string] }>();

/** 后台按会话限流（默认每分钟 60 次）：被拦下的请求没有执行，等一等再发是安全的。 */
const RETRY_DELAY_MS = 5_000;
const RETRY_LIMIT = 15;

interface Row {
  item: AdminApiPendingItem;
  state: "waiting" | "running" | "ok" | "failed";
  error: string;
}

const action = ref<"approve" | "reject">("approve");
const stage = ref<"closed" | "confirm" | "running" | "finished">("closed");
const rows = ref<Row[]>([]);
const reason = ref("");
const stopping = ref(false);
const throttled = ref(false);
const queue = useQueueStore();

const count = (state: Row["state"]): number =>
  rows.value.filter((row) => row.state === state).length;
const verb = computed(() => (action.value === "approve" ? "通过" : "拒绝"));
const groups = computed(() => new Set(rows.value.map((row) => row.item.groupId)).size);
const title = computed(() => {
  const total = rows.value.length;
  return stage.value === "running"
    ? `正在${verb.value}：${count("ok") + count("failed")} / ${total}`
    : stage.value === "finished"
      ? summary()
      : `${verb.value} ${total} 条入群申请？`;
});

function summary(): string {
  const failed = count("failed");
  const waiting = count("waiting");
  return [
    `已${verb.value} ${count("ok")} 条`,
    ...(failed > 0 ? [`${failed} 条未成功`] : []),
    ...(waiting > 0 ? [`${waiting} 条未处理`] : []),
  ].join("，");
}

function open(next: "approve" | "reject", items: readonly AdminApiPendingItem[]): void {
  action.value = next;
  rows.value = items.map((item) => ({ item, state: "waiting", error: "" }));
  reason.value = "";
  stopping.value = throttled.value = false;
  stage.value = "confirm";
}

defineExpose({
  approve: (items: readonly AdminApiPendingItem[]) => open("approve", items),
  reject: (items: readonly AdminApiPendingItem[]) => open("reject", items),
});

/** 离开页面就停在当前这一条，不在后台继续批。 */
onBeforeUnmount(() => {
  stopping.value = true;
});

async function submit(item: AdminApiPendingItem): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await (action.value === "approve"
        ? adminApi.approveJoin(item.requestId)
        : adminApi.rejectJoin(item.requestId, reason.value));
      return;
    } catch (cause) {
      const limited = cause instanceof ApiError && cause.code === "rate_limited";
      if (!limited || attempt >= RETRY_LIMIT || stopping.value) {
        throw cause;
      }
      throttled.value = true;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    } finally {
      throttled.value = false;
    }
  }
}

async function confirm(): Promise<void> {
  if (stage.value === "finished") {
    close();
    return;
  }
  stage.value = "running";
  for (const row of rows.value) {
    if (stopping.value) {
      break;
    }
    row.state = "running";
    try {
      await submit(row.item);
      row.state = "ok";
    } catch (cause) {
      row.state = "failed";
      row.error = errorText(cause);
      // 登录失效或连不上时，后面的也一定失败：停下来，剩下的保持「没处理」
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 0)) {
        stopping.value = true;
      }
    }
  }
  stage.value = "finished";
}

function close(): void {
  const finished = stage.value === "finished";
  const message = summary();
  stage.value = "closed";
  if (finished) {
    void queue.refresh();
    emit("done", `${message}。`);
  }
}
</script>

<template>
  <ModalDialog
    :open="stage !== 'closed'"
    :title="title"
    :busy="stage === 'running'"
    :confirm-text="stage === 'finished' ? '完成' : `确认${verb} ${rows.length} 条`"
    :confirm-only="stage === 'finished'"
    :danger="stage !== 'finished' && action === 'reject'"
    @close="close"
    @confirm="confirm"
  >
    <template v-if="stage === 'confirm'">
      <p v-if="action === 'approve'">
        以下申请人将加入{{ groups > 1 ? `各自申请的群（共 ${groups} 个群）` : "群" }}，通过后无法在此处撤回。
      </p>
      <template v-else>
        <p>以下申请将被拒绝。填写的理由适用于所有申请人。</p>
        <RejectReason id="batch-reject-reason" v-model="reason" />
      </template>
    </template>
    <p v-else-if="stage === 'running'" class="flex items-center justify-between gap-3" aria-live="polite">
      <span>{{ throttled ? "操作过于频繁，将在几秒后自动继续。" : "请不要关闭页面。" }}</span>
      <button type="button" class="text" :disabled="stopping" @click="stopping = true">
        {{ stopping ? "处理完当前条目后停止" : "停止" }}
      </button>
    </p>
    <p v-else-if="count('failed') > 0">未成功且未被其他审核员处理的申请会保留在列表中，可重试。</p>

    <ul class="batch" :aria-label="`要${verb}的申请`">
      <li v-for="row in rows" :key="row.item.requestId">
        <div class="min-w-0 flex-1">
          <b v-if="row.item.profile?.name" class="mr-2">{{ row.item.profile.name }}</b>
          <EntityLabel :entity="row.item.applicant" :fallback="row.item.userId" :details="false" />
          <span v-if="groups > 1" class="muted-text">
            · 群 <EntityLabel :entity="row.item.group" :fallback="row.item.groupId" :details="false" />
          </span>
          <ListCheck class="ml-2" :check="row.item.listCheck" />
          <LeftBefore class="ml-2" :left="row.item.left" />
          <span v-if="row.error" class="error block text-[13px]">{{ row.error }}</span>
          <span v-else class="muted-text answer">{{ row.item.reason || "未填写理由" }}</span>
        </div>
        <span v-if="row.state === 'ok'" class="ok">已{{ verb }}</span>
        <span v-else-if="row.state === 'failed'" class="error">未成功</span>
        <span v-else-if="row.state === 'running'" class="hint">处理中…</span>
        <span v-else-if="stage === 'finished'" class="hint">未处理</span>
      </li>
    </ul>
  </ModalDialog>
</template>

<style scoped>
.batch {
  overflow-y: auto;
  max-height: min(46vh, 420px);
  margin: 4px 0 0;
  padding: 0;
  border-top: 1px solid var(--line);
  list-style: none;
}

.batch li {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 2px;
  border-bottom: 1px solid var(--line);
}

.batch li > span {
  flex: none;
}

.answer {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
