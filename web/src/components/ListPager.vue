<script setup lang="ts">
/** 列表底部的翻页条；只有一页时不出现；页码的边界处理在 `usePagedList().goto`。 */
defineProps<{ page: number; totalPages: number }>();

const emit = defineEmits<{ goto: [page: number] }>();
</script>

<template>
  <nav v-if="totalPages > 1" class="pager" aria-label="翻页">
    <button
      type="button"
      class="link"
      :disabled="page <= 1"
      @click="emit('goto', page - 1)"
    >
      上一页
    </button>
    <span class="hint">第 {{ page }} / {{ totalPages }} 页</span>
    <button
      type="button"
      class="link"
      :disabled="page >= totalPages"
      @click="emit('goto', page + 1)"
    >
      下一页
    </button>
  </nav>
</template>
