<script setup lang="ts">
import { computed } from "vue";

import DurationInput from "@/components/DurationInput.vue";

/** 屡犯加重：第几次怎么处理。值是 `warn,600,86400` 这样的文本，数字是禁言秒数。 */
defineProps<{ id: string; disabled: boolean }>();

const model = defineModel<string>({ required: true });

/** 跟后端的 `ESCALATION_MAX_STEPS` 一致。 */
const MAX_STEPS = 6;
const steps = computed(() => model.value.split(",").filter((step) => step !== ""));

function write(next: readonly string[]): void {
  model.value = next.join(",");
}

function setStep(at: number, value: string): void {
  // 时长框清空时留个 0，交给后端报错；直接留空会让这一行消失
  write(steps.value.map((step, index) => (index === at ? value.replaceAll(",", "") || "0" : step)));
}

const kindOf = (step: string): string => (step === "warn" || step === "kick" ? step : "mute");

function setKind(at: number, kind: string): void {
  setStep(at, kind === "mute" ? "600" : kind);
}
</script>

<template>
  <div :id="id" class="grid gap-2" role="group" aria-label="各次违规的处理方式">
    <div v-for="(step, at) in steps" :key="at" class="flex flex-wrap items-center gap-2">
      <span class="w-20">第 {{ at + 1 }} 次{{ at > 0 && at === steps.length - 1 ? "起" : "" }}</span>
      <select
        class="!w-auto"
        :value="kindOf(step)"
        :aria-label="`第 ${at + 1} 次的处理方式`"
        :disabled="disabled"
        @change="setKind(at, ($event.target as HTMLSelectElement).value)"
      >
        <option value="warn">仅警告</option>
        <option value="mute">禁言</option>
        <option value="kick">移出群</option>
      </select>
      <DurationInput
        v-if="kindOf(step) === 'mute'"
        :id="`${id}-${at}`"
        :model-value="step"
        :disabled="disabled"
        @update:model-value="(value) => setStep(at, value)"
      />
      <button
        v-if="steps.length > 1"
        type="button"
        class="text"
        :aria-label="`删除第 ${at + 1} 次`"
        :disabled="disabled"
        @click="write(steps.filter((_, index) => index !== at))"
      >
        删除
      </button>
    </div>
    <div v-if="steps.length < MAX_STEPS">
      <button type="button" class="text" :disabled="disabled" @click="write([...steps, '86400'])">
        添加一档
      </button>
    </div>
  </div>
</template>
