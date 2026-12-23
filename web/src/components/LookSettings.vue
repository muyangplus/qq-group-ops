<script setup lang="ts">
import { ref } from "vue";

import SegmentTabs from "@/components/SegmentTabs.vue";
import { crossfade } from "@/lib/motion";
import {
  look,
  palette,
  saveLook,
  savePalette,
  saveTheme,
  themeChoice,
  type Look,
  type Palette,
  type ThemeChoice,
} from "@/lib/theme";

/** 界面外观设置：外观、配色、明暗三项各选各的；只记在这台设备上。 */
const LOOKS: Array<{ value: Look; label: string; hint: string }> = [
  { value: "sky", label: "浅蓝卡片", hint: "一张张卡片排开" },
  { value: "mono", label: "黑白双栏", hint: "左边列表，右边详情" },
];
const PALETTES: Array<{ value: Palette; label: string }> = [
  { value: "calm", label: "素色" },
  { value: "vivid", label: "鲜艳" },
];
const THEMES: Array<{ value: ThemeChoice; label: string }> = [
  { value: "auto", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];
const theme = ref(themeChoice());
const color = ref(palette.value);
</script>

<template>
  <div class="grid w-[300px] max-w-full gap-3 p-2.5">
    <div class="grid grid-cols-2 gap-2.5" role="group" aria-label="界面外观">
      <button
        v-for="option in LOOKS"
        :key="option.value"
        type="button"
        class="bare look"
        :aria-pressed="look === option.value"
        @click="crossfade(() => saveLook(option.value))"
      >
        <span class="sample" :class="option.value" aria-hidden="true">
          <i /><span><i /><i /><i /><i /></span>
        </span>
        <span class="mt-2 block font-bold">{{ option.label }}</span>
        <span class="block text-[12px] text-muted">{{ option.hint }}</span>
      </button>
    </div>
    <SegmentTabs v-model="color" label="配色" :options="PALETTES" @change="crossfade(() => savePalette(color))" />
    <SegmentTabs v-model="theme" label="明暗" :options="THEMES" @change="crossfade(() => saveTheme(theme))" />
  </div>
</template>

<style scoped>
.look {
  padding: 8px;
  border: 2px solid var(--line);
  border-radius: 14px;
  transition: border-color 0.15s;
}

.look[aria-pressed="true"] {
  border-color: var(--bar);
}

/* 缩略图画的是固定的两种外观，不跟着当前配色变 */
.sample {
  display: grid;
  grid-template-columns: 1fr 3fr;
  gap: 4px;
  height: 62px;
  padding: 5px;
  border-radius: 8px;
}

.sample i {
  border-radius: 4px;
}

.sample > span {
  display: grid;
  gap: 4px;
}

.sample.sky {
  background: #dfe4ec;
}

.sample.sky i {
  background: #fff;
}

.sample.sky > span {
  grid-template-columns: 1fr 1fr;
}

.sample.mono {
  border: 1px solid #d3d5da;
  background: #fff;
}

.sample.mono i {
  background: #ededf0;
}

.sample.mono > span {
  grid-template-columns: 2fr 3fr;
  grid-template-rows: repeat(3, 1fr);
}

.sample.mono > span i:nth-child(1) {
  background: #111214;
}

.sample.mono > span i:nth-child(2) {
  grid-area: 1 / 2 / 4 / 3;
}

.segments {
  justify-content: space-between;
  background: var(--soft);
}

.segments :deep(button) {
  flex: 1;
  padding: 3px 8px;
}
</style>
