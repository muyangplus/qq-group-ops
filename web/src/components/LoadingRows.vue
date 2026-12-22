<script setup lang="ts">
/** 数据还没回来时的占位：几条灰色的假条目，比一行「加载中」更像将要出现的内容。 */
</script>

<template>
  <div class="loading-rows" role="status">
    <span class="sr-only">加载中…</span>
    <i v-for="row in 4" :key="row" aria-hidden="true" />
  </div>
</template>
