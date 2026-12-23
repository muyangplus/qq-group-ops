<script setup lang="ts">
import { computed, ref, watch } from "vue";

import type { AdminApiEntityRef } from "@/api/admin";
import AppIcon from "@/components/AppIcon.vue";

/**
 * 头像：有 QQ 头像就显示它；没有或加载失败时用名字的第一个字，再没有就用人形图标。
 * 底色由 `id` 决定，同一个人到处都一样。
 */
const props = defineProps<{
  id: string;
  name?: string | undefined;
  /** 给了才有 QQ 头像与昵称。 */
  entity?: AdminApiEntityRef | undefined;
}>();

const failed = ref(false);
watch(
  () => props.entity?.avatarUrl,
  () => {
    failed.value = false;
  },
);
const photo = computed(() => (failed.value ? undefined : props.entity?.avatarUrl));

/** 只差色相；深浅和饱和度在 `styles.css` 的 `.avatar`，明暗两套各一份。 */
const HUES = [212, 18, 262, 165, 38, 338, 232] as const;

const initial = computed(() => [...(props.name?.trim() || props.entity?.nickname || "")][0]);
const hue = computed(() => {
  let hash = 0;
  for (const char of props.id) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return HUES[hash % HUES.length]!;
});
</script>

<template>
  <span class="avatar" :style="{ '--hue': hue }" aria-hidden="true">
    <span v-if="initial" class="col-start-1 row-start-1">{{ initial }}</span>
    <AppIcon v-else name="person" :size="20" class="col-start-1 row-start-1" />
    <!-- 盖在首字上面：图片没加载出来之前先看到首字。不带来源页地址给头像服务。 -->
    <img
      v-if="photo"
      :src="photo"
      alt=""
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      class="col-start-1 row-start-1 h-full w-full rounded-full object-cover"
      @error="failed = true"
    />
  </span>
</template>
