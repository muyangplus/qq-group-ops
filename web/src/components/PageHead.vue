<script setup lang="ts">
import { ref } from "vue";

/**
 * 页面抬头：标题 + 一句话说明 + 右侧操作（选群、刷新等）。
 *
 * 口径、限制、与机器人指令的关系这类长说明放 `help` 插槽，默认收起：
 * 天天用的人不必每次都绕过它，第一次来的人点「说明」就能看到。
 */
defineProps<{ title: string; sub?: string }>();

const helpOpen = ref(false);
</script>

<template>
  <header class="page-head">
    <div class="page-head-row">
      <h1>{{ title }}</h1>
      <div v-if="$slots['default']" class="page-actions"><slot /></div>
    </div>
    <p v-if="sub || $slots['help']" class="page-sub">
      {{ sub }}
      <button
        v-if="$slots['help']"
        type="button"
        class="text"
        :aria-expanded="helpOpen"
        @click="helpOpen = !helpOpen"
      >
        {{ helpOpen ? "收起说明" : "说明" }}
      </button>
    </p>
    <div v-if="$slots['help']" v-show="helpOpen" class="page-help-body"><slot name="help" /></div>
  </header>
</template>
