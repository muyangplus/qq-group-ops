<script setup lang="ts">
import { RouterLink } from "vue-router";

import LoadingRows from "@/components/LoadingRows.vue";

/** 工作台上的一块：标题 + 数量 + 去完整页面的链接；拉不到、加载中、没有内容时各自说明。 */
defineProps<{
  title: string;
  /** 完整页面的路由名与链接文字。 */
  to?: string;
  link?: string;
  count?: number;
  error?: string;
  loading?: boolean;
  /** 没有内容时的说明；有内容就不传。 */
  empty?: string | undefined;
}>();
</script>

<template>
  <section class="panel block">
    <header class="flex items-center gap-2">
      <h2 class="panel-title">{{ title }}</h2>
      <span v-if="count" class="count !ml-0">{{ count }}</span>
      <RouterLink v-if="to" :to="{ name: to }" class="ml-auto font-semibold no-underline hover:underline">
        {{ link }}
      </RouterLink>
    </header>
    <p v-if="error" class="error !mb-0 mt-3">{{ error }}</p>
    <LoadingRows v-else-if="loading" />
    <p v-else-if="empty" class="placeholder">{{ empty }}</p>
    <div v-else class="mt-2"><slot /></div>
  </section>
</template>

<style scoped>
.block {
  padding: 20px 24px;
}

/* 黑白外观不套框，标题下一条线分开 */
:root[data-look="mono"] .block {
  padding: 0 0 8px;
  border: 0;
  background: none;
}

:root[data-look="mono"] .block header {
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line);
}

@media (max-width: 860px) {
  .block {
    padding: 18px 16px;
  }
}
</style>
