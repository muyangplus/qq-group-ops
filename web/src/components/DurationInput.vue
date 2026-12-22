<script setup lang="ts">
import { ref, watch } from "vue";

import { DURATION_UNITS, durationUnit } from "@/lib/duration";

/**
 * 时长：数字 + 单位，`v-model` 仍是秒数的文本（后端认的就是秒）。
 *
 * 数字写错时把原文交出去，由使用方按「不是整数」提示；`id` 落在数字框上。
 */
defineOptions({ inheritAttrs: false });
defineProps<{ id: string; disabled?: boolean }>();

const model = defineModel<string>({ required: true });

const amount = ref("");
const unit = ref(60);

function toSeconds(): string {
  const text = amount.value.trim();
  return /^\d+$/.test(text) ? String(Number(text) * unit.value) : text;
}

/** 外面改了值（切群、点了常用时长）才重新拆；自己打字时不动单位。 */
watch(
  model,
  (text) => {
    if (text === toSeconds()) {
      return;
    }
    if (/^\d+$/.test(text)) {
      unit.value = durationUnit(Number(text));
      amount.value = String(Number(text) / unit.value);
    } else {
      amount.value = text;
    }
  },
  { immediate: true },
);

function onInput(): void {
  model.value = toSeconds();
}
</script>

<template>
  <span class="inline-flex items-center gap-2">
    <input
      :id="id"
      v-model="amount"
      type="text"
      inputmode="numeric"
      class="!w-24"
      :disabled="disabled"
      @input="onInput"
    />
    <select v-model="unit" aria-label="单位" class="!w-auto" :disabled="disabled" @change="onInput">
      <option v-for="item in DURATION_UNITS" :key="item.seconds" :value="item.seconds">
        {{ item.label }}
      </option>
    </select>
  </span>
</template>
