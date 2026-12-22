<script setup lang="ts">
import { computed } from "vue";

import type { AdminApiEntityRef } from "@/api/admin";
import AppIcon from "@/components/AppIcon.vue";

/** 头像：有名字用第一个字，没有就用人形图标；颜色由 `id` 决定，同一个人到处都一样。 */
const props = defineProps<{
  id: string;
  name?: string | undefined;
  /** 这个人的展示信息（昵称、头像图片从这里取）。 */
  entity?: AdminApiEntityRef | undefined;
}>();

/** 每组两端都够深，白字读得清。 */
const COLORS = [
  ["#3f9cf5", "#0f62d6"],
  ["#ef7f57", "#c94a22"],
  ["#9676f0", "#6a42d8"],
  ["#22a78c", "#0b7a64"],
  ["#d9891f", "#a96205"],
  ["#ea6490", "#c4356a"],
  ["#6487f2", "#3a58d8"],
] as const;

const initial = computed(() => [...(props.name?.trim() ?? "")][0]);
const background = computed(() => {
  let hash = 0;
  for (const char of props.id) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  const [from, to] = COLORS[hash % COLORS.length]!;
  return `linear-gradient(160deg, ${from}, ${to})`;
});
</script>

<template>
  <span class="avatar" :style="{ background }" aria-hidden="true">
    <template v-if="initial">{{ initial }}</template>
    <AppIcon v-else name="person" :size="20" />
  </span>
</template>
