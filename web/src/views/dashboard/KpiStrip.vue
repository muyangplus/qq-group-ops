<script setup lang="ts">
import AppIcon, { type IconName } from "@/components/AppIcon.vue";

/** 浅蓝外观工作台顶上的一排数字；还没拿到的显示「—」。 */
export interface Kpi {
  icon: IconName;
  label: string;
  value: number | null;
  /** 图标底色（两端都够深，白图标看得清）。 */
  colors: readonly [string, string];
}

defineProps<{ items: Kpi[] }>();
</script>

<template>
  <dl class="panel kpis">
    <div v-for="item in items" :key="item.label">
      <span
        class="mark"
        :style="{ background: `linear-gradient(160deg, ${item.colors[0]}, ${item.colors[1]})` }"
      >
        <AppIcon :name="item.icon" :size="23" />
      </span>
      <div class="flex flex-col-reverse">
        <dt class="text-muted">{{ item.label }}</dt>
        <dd class="text-[30px] font-bold leading-tight tracking-tight tabular-nums">
          {{ item.value ?? "—" }}
        </dd>
      </div>
    </div>
  </dl>
</template>

<style scoped>
.kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.kpis > div {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 18px 24px;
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

  .kpis > div:nth-child(3) {
    border-left: 0;
  }

  .kpis > div:nth-child(n + 3) {
    border-top: 1px solid var(--line);
  }

  .kpis dd {
    font-size: 25px;
  }
}
</style>
