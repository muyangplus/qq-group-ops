<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";

/**
 * 一行的「详情」：完整官方长码、内部 id、原文只放在这里（正文只出展示名）。
 *
 * 点开是右侧抽屉（手机上从底部出来）：放在单元格里展开会把整行撑乱。
 * 内容写成 `<dt>` / `<dd>`。
 */
withDefaults(defineProps<{ title?: string }>(), { title: "详情" });

const drawer = ref<HTMLDialogElement | null>(null);

/** 点抽屉外面的遮罩也能关。 */
function onBackdrop(event: MouseEvent): void {
  if (event.target === drawer.value) {
    drawer.value?.close();
  }
}

onBeforeUnmount(() => drawer.value?.close());
</script>

<template>
  <div class="detail-fold">
    <button type="button" class="text" @click="drawer?.showModal()">详情</button>
    <dialog ref="drawer" class="drawer" @click="onBackdrop">
      <div class="drawer-body">
        <div class="drawer-head">
          <h2>{{ title }}</h2>
          <button type="button" class="link" @click="drawer?.close()">关闭</button>
        </div>
        <dl class="detail-list"><slot /></dl>
      </div>
    </dialog>
  </div>
</template>
