<script setup lang="ts">
import { computed, ref } from "vue";

import type { AdminApiReportDailyPoint } from "@/api/admin";

/**
 * 每日事件柱状图：只有一个系列，所以不配图例；某天的明细在图上方的一行里，
 * 鼠标移上去或手指点一下就换（悬浮提示框在手机上会被手指挡住）。完整数字在下面的表里。
 */
const props = defineProps<{ points: AdminApiReportDailyPoint[] }>();

const picked = ref<string | null>(null);

const max = computed(() => Math.max(1, ...props.points.map((point) => point.events)));
/** 没指着哪天时显示最近一天。 */
const shown = computed(
  () => props.points.find((point) => point.date === picked.value) ?? props.points.at(-1),
);
const summary = computed(() => {
  const point = shown.value;
  if (!point) {
    return "";
  }
  const parts = [
    ["通过", point.approvals],
    ["拒绝", point.rejections],
    ["超时", point.expired],
    ["处罚", point.punishments],
    ["报名", point.registrations],
    ["投递", point.deliveries],
  ] as const;
  const rows = parts.filter(([, count]) => count > 0);
  return rows.map(([label, count]) => `${label} ${count}`).join("，");
});

function height(point: AdminApiReportDailyPoint): string {
  return `${(point.events / max.value) * 100}%`;
}
</script>

<template>
  <figure v-if="shown" class="chart">
    <figcaption>
      <b>{{ shown.date.slice(5) }}</b> 共 {{ shown.events }} 件
      <span class="hint">{{ summary }}</span>
    </figcaption>
    <div class="plot" aria-hidden="true" @pointerleave="picked = null">
      <span class="top">{{ max }}</span>
      <div
        v-for="point in points"
        :key="point.date"
        class="slot"
        :class="{ active: point.date === shown.date }"
        @pointerenter="picked = point.date"
        @click="picked = point.date"
      >
        <span class="column" :style="{ height: height(point) }" />
      </div>
    </div>
    <p class="axis" aria-hidden="true">
      <span>{{ points[0]?.date.slice(5) }}</span>
      <span>{{ points.at(-1)?.date.slice(5) }}</span>
    </p>
  </figure>
</template>

<style scoped>
.chart {
  margin: 14px 0 0;
}

.plot {
  position: relative;
  display: flex;
  height: 180px;
  margin-top: 10px;
  border-top: 1px dashed var(--line);
  border-bottom: 1px solid var(--line-strong);
}

.top {
  position: absolute;
  top: 2px;
  left: 0;
  color: var(--muted);
  font-size: 12px;
  pointer-events: none;
}

/* 整列都能指中，不用瞄准柱子 */
.slot {
  display: flex;
  flex: 1 1 0;
  align-items: flex-end;
  justify-content: center;
  min-width: 0;
  padding: 0 1px;
}

.column {
  width: 100%;
  max-width: 44px;
  border-radius: 6px 6px 0 0;
  background: var(--bar-soft);
  transform-origin: bottom;
  transition:
    height 0.4s var(--ease),
    background-color 0.15s;
  animation: grow-y 0.5s var(--ease);
}

.slot.active .column {
  background: var(--bar);
}

.axis {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
  color: var(--muted);
  font-size: 12px;
}
</style>
