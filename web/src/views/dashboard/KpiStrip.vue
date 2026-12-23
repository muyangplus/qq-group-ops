<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";

import AppIcon, { type IconName } from "@/components/AppIcon.vue";
import CountUp from "@/views/dashboard/CountUp.vue";

/** 浅蓝外观工作台顶上的一排数字，点了去对应的页面；还没拿到的显示「—」。 */
export interface Kpi {
  icon: IconName;
  label: string;
  /** 点了去哪；数字是筛过的，就带着同样的条件过去。 */
  to: RouteLocationRaw;
  value: number | null;
  /** 「鲜艳」配色下图标底的色调，见 `styles.css` 的 `.tone-*`；素色下都是灰底。 */
  tone: string;
}

defineProps<{ items: Kpi[] }>();
</script>

<template>
  <dl class="panel kpis" :style="{ '--kpis': items.length }">
    <div v-for="item in items" :key="item.label">
      <span class="mark" :class="item.tone">
        <AppIcon :name="item.icon" :size="23" />
      </span>
      <div class="flex flex-col-reverse">
        <dt class="text-muted">
          <RouterLink :to="item.to">{{ item.label }}</RouterLink>
        </dt>
        <dd class="text-[30px] font-bold leading-tight tracking-tight tabular-nums">
          <CountUp :value="item.value" />
        </dd>
      </div>
    </div>
  </dl>
</template>

<style scoped>
.kpis {
  display: grid;
  grid-template-columns: repeat(var(--kpis), minmax(0, 1fr));
  overflow: hidden;
}

.kpis > div {
  position: relative;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 18px 20px;
  transition: background-color 0.15s;
}

.kpis > div:hover {
  background: var(--row-hover);
}

.kpis a {
  color: inherit;
  text-decoration: none;
}

/* 整格都能点 */
.kpis a::after {
  content: "";
  position: absolute;
  inset: 0;
}

.kpis > div + div {
  border-left: 1px solid var(--line);
}

.mark {
  display: grid;
  flex: none;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 16px;
  background: var(--soft);
  color: var(--muted);
}

[data-color="vivid"] .mark {
  background: linear-gradient(160deg, var(--from), var(--to));
  color: #fff;
}

.kpis dt {
  white-space: nowrap;
}

@media (max-width: 1080px) {
  .kpis > div {
    gap: 12px;
    padding: 16px 14px;
  }

  .mark {
    width: 40px;
    height: 40px;
    border-radius: 13px;
  }

  .kpis dt {
    font-size: 13px;
  }
}

@media (max-width: 860px) {
  .kpis {
    grid-template-columns: 1fr 1fr;
  }

  .kpis > div {
    padding: 14px 16px;
  }

  .kpis > div:nth-child(odd) {
    border-left: 0;
  }

  .kpis > div:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }

  .kpis > div:nth-child(n + 3) {
    border-top: 1px solid var(--line);
  }

  .kpis dd {
    font-size: 25px;
  }
}
</style>
