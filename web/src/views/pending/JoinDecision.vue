<script setup lang="ts">
import { ref } from "vue";

import { adminApi, type AdminApiPendingItem } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import { entityLabel } from "@/lib/entity";
import { useQueueStore } from "@/stores/queue";

/**
 * 通过 / 拒绝入群申请的二次确认（入群审批页与工作台共用）。
 *
 * 用法：页面放一个，按钮调 `approve(item)` / `reject(item)` 打开弹窗；
 * 拒绝可以写自定义理由，留空由后端自动写明原因（没写班级、班级不存在等）。
 */
defineProps<{
  /** 服务端给的失败原因（页面持有）。 */
  error: string;
}>();

const emit = defineEmits<{ done: [message: string]; failed: [text: string] }>();

const queue = useQueueStore();

/** 点一下就填进理由框，还能接着改。 */
const REASONS = ["资料不完整，请补齐后重新申请", "不是本群的班级或学院", "请写明班级和姓名后重新申请"];

/** 两个独立的弹窗目标：通过 / 拒绝各自一次确认，不共用状态。 */
const approveTarget = ref<AdminApiPendingItem | null>(null);
const rejectTarget = ref<AdminApiPendingItem | null>(null);
const rejectReason = ref("");
const { pending: busy, run } = useTask((text) => emit("failed", text));

defineExpose({
  approve(item: AdminApiPendingItem): void {
    approveTarget.value = item;
  },
  reject(item: AdminApiPendingItem): void {
    rejectReason.value = "";
    rejectTarget.value = item;
  },
});

/** 操作回执里也别再露 openid：优先绑定号 / 短码，退回 `userId`。 */
function finish(item: AdminApiPendingItem, message: string): void {
  approveTarget.value = null;
  rejectTarget.value = null;
  void queue.refresh();
  emit("done", `${message}（${entityLabel(item.applicant, item.userId)}）`);
}

async function confirmApprove(): Promise<void> {
  const item = approveTarget.value;
  if (item) {
    await run(async () => {
      finish(item, (await adminApi.approveJoin(item.requestId)).message);
    });
  }
}

async function confirmReject(): Promise<void> {
  const item = rejectTarget.value;
  if (item) {
    await run(async () => {
      finish(item, (await adminApi.rejectJoin(item.requestId, rejectReason.value)).message);
    });
  }
}
</script>

<template>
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
    <label for="reject-reason">拒绝理由（对方会看到；留空会自动写明原因）</label>
    <input
      id="reject-reason"
      v-model="rejectReason"
      type="text"
      maxlength="120"
      placeholder="可以自己写，也可以点下面的"
    />
    <div class="chips">
      <button
        v-for="reason in REASONS"
        :key="reason"
        type="button"
        class="chip pick"
        @click="rejectReason = reason"
      >
        {{ reason }}
      </button>
    </div>
  </ModalDialog>
</template>
