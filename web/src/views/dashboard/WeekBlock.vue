<script setup lang="ts">
import { computed } from "vue";

import DashBlock from "@/views/dashboard/DashBlock.vue";

/** 近 7 天每天处理了多少件：每根柱子上直接写数字，今天的用实色。 */
export interface DayCount {
  /** `YYYY-MM-DD`。 */
  date: string;
  events: number;
}

const props = defineProps<{ days: DayCount[] | null; error: string }>();

const max = computed(() => Math.max(1, ...(props.days ?? []).map((day) => day.events)));

function weekday(date: string): string {
  return "日一二三四五六"[new Date(`${date}T00:00:00`).getDay()] ?? "";
}
</script>

<template>
  <DashBlock
    title="近 7 天处理量"
    to="reports"
    link="看报表"
    :error="error"
    :loading="days === null"
    :empty="days?.length === 0 ? '还没有数据。' : undefined"
  >
    <ol class="week">
      <li v-for="day in days ?? []" :key="day.date" :title="day.date">
        <span class="tabular-nums">{{ day.events }}</span>
        <i :style="{ height: `${Math.max(3, (day.events / max) * 72)}px` }" />
        <span><span class="sr-only">星期</span>{{ weekday(day.date) }}</span>
      </li>
    </ol>
  </DashBlock>
</template>

<style scoped>
.week {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  min-height: 128px;
}

.week li {
  display: grid;
  flex: 1;
  gap: 4px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}

.week i {
  display: block;
  border-radius: min(var(--radius-control), 8px);
  background: var(--bar-soft);
  transform-origin: bottom;
  animation: grow-y 0.5s var(--ease);
}

.week li:last-child {
  color: var(--ink);
  font-weight: 700;
}

.week li:last-child i {
  background: var(--bar);
}
</style>
