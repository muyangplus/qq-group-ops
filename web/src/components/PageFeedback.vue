<script setup lang="ts">
import LoadingRows from "@/components/LoadingRows.vue";

/**
 * 页面顶部的报错 / 回执，以及列表的「加载中 / 没有数据」占位。
 *
 * 「加载中」只在还没有数据时出现：刷新时保留旧列表，页面不跳动。
 * 出错时不显示「没有数据」—— 那会让人以为真的是空的。
 */
defineProps<{
  error?: string;
  notice?: string;
  loading?: boolean;
  /** 现在没有可显示的数据。 */
  empty?: boolean;
  emptyText?: string;
}>();
</script>

<template>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <p v-if="notice" class="ok" role="status">{{ notice }}</p>
  <template v-if="empty">
    <LoadingRows v-if="loading" />
    <p v-else-if="!error && emptyText" class="placeholder">{{ emptyText }}</p>
  </template>
</template>
