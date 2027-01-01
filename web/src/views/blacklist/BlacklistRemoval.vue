<script setup lang="ts">
import { ref } from "vue";

import { adminApi, type AdminApiBlacklistEntry } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useTask } from "@/composables/useTask";

/** 解除黑名单的二次确认（黑名单页与「查人」共用）：按钮调 `open(entry)`。 */
defineProps<{
  /** 服务端给的失败原因（页面持有）。 */
  error: string;
}>();

const emit = defineEmits<{ done: [message: string]; failed: [text: string] }>();

const { groupLabel } = useGroupScope();

/** 正在确认的那条（`null` = 没有弹窗）；范围取条目自己的 `scope`。 */
const target = ref<AdminApiBlacklistEntry | null>(null);
const { pending: busy, run } = useTask((text) => emit("failed", text));

defineExpose({
  open(entry: AdminApiBlacklistEntry): void {
    target.value = entry;
  },
});

async function confirm(): Promise<void> {
  const entry = target.value;
  if (entry === null) {
    return;
  }
  await run(async () => {
    const response = await adminApi.removeBlacklist({
      scope: entry.scope,
      // 解除全局不带群；解除本群必须带这条记录所属的群
      group: entry.scope === "group" ? entry.groupId : undefined,
      userId: entry.userId,
    });
    target.value = null;
    emit("done", response.result.message);
  });
}
</script>

<template>
  <ModalDialog
    :open="target !== null"
    :title="target?.scope === 'global' ? '移出全局黑名单？' : '移出本群黑名单？'"
    :busy="busy"
    :error="error"
    confirm-text="确认解除"
    @close="target = null"
    @confirm="confirm"
  >
    <template v-if="target">
      <p>
        <EntityLabel
          class="strong"
          :entity="target.user"
          :fallback="target.userId"
          :details="false"
        />
        {{
          target.scope === "global"
            ? "可以重新申请加入所有已绑定群。"
            : `可以重新申请加入群 ${groupLabel(target.groupId)}。`
        }}
      </p>
      <p>仅取消拦截，<b>不会自动恢复群成员身份</b>。</p>
    </template>
  </ModalDialog>
</template>
