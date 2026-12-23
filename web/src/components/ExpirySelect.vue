<script setup lang="ts">
import { computed, ref } from "vue";

import { EXPIRY_DAYS_MAX, parseExpiryDays } from "@/lib/expiry";

/**
 * 多久后自动失效（黑名单、群里的权限共用）。
 *
 * `undefined` = 永久，`null` = 选了自定义但天数还没填对（使用方据此不让提交）。
 */
const props = defineProps<{ id: string; label: string }>();

const model = defineModel<number | null | undefined>({ required: true });

const PRESETS = [7, 30, 90];
const isCustom = ref(false);
const custom = ref("");

const choice = computed({
  get: () => (isCustom.value ? "custom" : (model.value ?? "")),
  set: (value: number | string) => {
    isCustom.value = value === "custom";
    custom.value = "";
    model.value = isCustom.value ? null : value === "" ? undefined : Number(value);
  },
});

function onInput(): void {
  model.value = parseExpiryDays(custom.value);
}
</script>

<template>
  <span class="field">
    <label :for="props.id">{{ props.label }}</label>
    <span class="inline-flex items-center gap-2">
      <select :id="props.id" v-model="choice">
        <option value="">永久</option>
        <option v-for="days in PRESETS" :key="days" :value="days">{{ days }} 天</option>
        <option value="custom">自己填</option>
      </select>
      <template v-if="isCustom">
        <input
          v-model="custom"
          type="text"
          inputmode="numeric"
          class="!w-20"
          aria-label="天数"
          :placeholder="`1–${EXPIRY_DAYS_MAX}`"
          @input="onInput"
        />
        <span class="whitespace-nowrap">天</span>
      </template>
    </span>
  </span>
</template>
