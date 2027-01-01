<script setup lang="ts">
import { RouterLink } from "vue-router";

/** 点人名（或头像）看这个人的全部记录。 */
defineProps<{ userId: string }>();
</script>

<template>
  <RouterLink
    class="person-link"
    :to="{ name: 'person', params: { userId } }"
    title="查看该成员的全部记录"
  >
    <slot />
  </RouterLink>
</template>
