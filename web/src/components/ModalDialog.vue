<script setup lang="ts">
/**
 * 极简模态框（E2-c）：二次确认与「要填理由」的操作用它。
 *
 * 只用原生 `<dialog>`：无依赖、自带焦点管理与 Esc 关闭（浏览器已实现多年），
 * 比引一套弹窗组件轻得多。`autoFocus` 交给内容自己控制。
 */
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { fadeOutCopy } from "@/lib/motion";

const props = defineProps<{
  open: boolean;
  title: string;
  /** 确认按钮文案；`danger = true` 时用危险色。 */
  confirmText?: string;
  danger?: boolean;
  busy?: boolean;
  /** 只剩「知道了」这类收尾按钮，不显示「取消」。 */
  confirmOnly?: boolean;
  /**
   * 页面持有的错误文本。弹窗会盖住页面上的提示，所以点过「确认」后失败的原因在这里也显示一份；
   * 打开弹窗之前就有的旧错误不带进来。
   */
  error?: string;
}>();

const emit = defineEmits<{ close: []; confirm: [] }>();

const dialog = ref<HTMLDialogElement | null>(null);
/** 这次打开之后有没有点过「确认」。 */
const confirmed = ref(false);

function confirm(): void {
  confirmed.value = true;
  emit("confirm");
}

watch(
  () => props.open,
  (open) => {
    confirmed.value = false;
    const element = dialog.value;
    if (!element) {
      return;
    }
    if (open && !element.open) {
      element.showModal();
    }
    if (!open && element.open) {
      // 页面往往一关就把数据清空：淡出的是关之前的样子，真正的弹窗立刻关掉
      fadeOutCopy(element);
      element.close();
    }
  },
);

onMounted(() => {
  const element = dialog.value;
  if (!element) {
    return;
  }
  // Esc 关闭：`dialog` 原生会 close，这里补一次事件同步给父组件；请求在跑时不让关（和「取消」一致）
  element.addEventListener("cancel", (event) => {
    if (props.busy) {
      event.preventDefault();
      return;
    }
    emit("close");
  });
});

onBeforeUnmount(() => {
  dialog.value?.close();
});
</script>

<template>
  <dialog ref="dialog" class="modal">
    <h2>{{ title }}</h2>
    <div class="modal-body">
      <slot />
      <p v-if="error && confirmed && !busy" class="error" role="alert">{{ error }}</p>
    </div>
    <div class="modal-actions">
      <button
        v-if="!confirmOnly"
        type="button"
        class="link"
        :disabled="busy"
        @click="emit('close')"
      >
        取消
      </button>
      <button
        type="button"
        :class="{ danger: props.danger }"
        :disabled="busy"
        @click="confirm"
      >
        {{ busy ? "处理中…" : (confirmText ?? "确认") }}
      </button>
    </div>
  </dialog>
</template>
