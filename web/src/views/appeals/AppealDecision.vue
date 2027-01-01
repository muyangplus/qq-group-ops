<script setup lang="ts">
import { ref } from "vue";

import { adminApi, type AdminApiAppealItem } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import { useQueueStore } from "@/stores/queue";

/**
 * 通过 / 驳回申诉的二次确认（申诉页与工作台共用），用法同 `JoinDecision`。
 *
 * 失败不关弹窗：错误同时显示在弹窗里，可以直接重试或取消。
 */
defineProps<{
  /** 服务端给的失败原因（页面持有）。 */
  error: string;
}>();

const emit = defineEmits<{ done: [message: string]; failed: [text: string] }>();

const queue = useQueueStore();

/** 点一下就填进理由框，还能接着改。 */
const REASONS = [
  "处罚依据清楚，维持原处罚",
  "多次违规，维持原处罚",
  "未说明具体情况，请补充后重新申诉",
];

/** 通过 / 驳回各一个确认弹窗：驳回要填理由、通过不用，所以不共用状态。 */
const approveTarget = ref<AdminApiAppealItem | null>(null);
const rejectTarget = ref<AdminApiAppealItem | null>(null);
const rejectNote = ref("");
const { pending: busy, run } = useTask((text) => emit("failed", text));

defineExpose({
  approve(item: AdminApiAppealItem): void {
    approveTarget.value = item;
  },
  reject(item: AdminApiAppealItem): void {
    rejectNote.value = "";
    rejectTarget.value = item;
  },
});

async function decide(
  item: AdminApiAppealItem,
  decision: "accept" | "reject",
  body: { note?: string } = {},
): Promise<void> {
  await run(async () => {
    const response = await adminApi.decideAppeal(item.code, decision, body);
    approveTarget.value = null;
    rejectTarget.value = null;
    void queue.refresh();
    emit("done", response.result.message);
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
        的处罚 <code>{{ approveTarget.punishmentCode }}</code>（逐项解除禁言、拉黑等），并私信通知本人。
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
      <label for="appeal-reject-note">驳回理由（会私信申诉人；留空时显示「已驳回」）</label>
      <input
        id="appeal-reject-note"
        v-model="rejectNote"
        type="text"
        maxlength="200"
        placeholder="可自行填写，或选择下方的常用理由"
      />
      <div class="chips">
        <button
          v-for="reason in REASONS"
          :key="reason"
          type="button"
          class="chip pick"
          @click="rejectNote = reason"
        >
          {{ reason }}
        </button>
      </div>
    </template>
  </ModalDialog>
</template>
