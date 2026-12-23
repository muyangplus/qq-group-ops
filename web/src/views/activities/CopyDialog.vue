<script setup lang="ts">
import { ref, watch } from "vue";

import type { AdminApiActivityItem } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";

/** 复制活动前先确认标题；请求由页面发。 */
const props = defineProps<{
  item: AdminApiActivityItem | null;
  busy: boolean;
  error: string;
}>();

const emit = defineEmits<{ close: []; confirm: [title: string] }>();

const title = ref("");
watch(
  () => props.item,
  (item) => {
    title.value = item?.title ?? "";
  },
);

function confirm(): void {
  const text = title.value.trim();
  if (text.length > 0) {
    emit("confirm", text);
  }
}
</script>

<template>
  <ModalDialog
    :open="item !== null"
    title="复制活动"
    :busy="busy"
    :error="error"
    confirm-text="复制成草稿"
    @close="emit('close')"
    @confirm="confirm"
  >
    <template v-if="item">
      <label for="activity-copy-title">新活动的标题</label>
      <input
        id="activity-copy-title"
        v-model="title"
        maxlength="60"
        :disabled="busy"
        @keyup.enter="confirm"
      />
      <p class="hint">
        简介、链接、名额、报名限制、附加问题、发布群和提醒设置都会带过去。
        报名的人，以及开始、截止和群里提醒的时间不带，要重新填。
      </p>
    </template>
  </ModalDialog>
</template>
