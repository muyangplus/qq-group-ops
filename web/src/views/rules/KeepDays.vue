<script setup lang="ts">
import { computed } from "vue";

import { formatDateTime } from "@/lib/format";

/** 名单保留多少天，并说清是哪天删。 */
const props = defineProps<{ id: string; max: number }>();
const model = defineModel<number>({ required: true });

const OPTIONS = [7, 14, 30, 60, 90, 180];
const options = computed(() => OPTIONS.filter((days) => days <= props.max));
const until = computed(() =>
  formatDateTime(Date.now() + model.value * 86_400_000).slice(0, 10),
);
</script>

<template>
  <div class="field">
    <label :for="id">多久以后自动删除</label>
    <select :id="id" v-model="model">
      <option v-for="days in options" :key="days" :value="days">{{ days }} 天</option>
    </select>
    <span class="muted-text">
      {{ until }} 删除。到期前可以再改；数据库备份里的旧副本要等备份轮换才会消失。
    </span>
  </div>
</template>
