<script setup lang="ts">
import { computed } from "vue";

import DurationInput from "@/components/DurationInput.vue";
import EscalationSteps from "@/views/rules/EscalationSteps.vue";
import type { RuleFieldDef } from "@/views/rules/ruleFields";

/** 一个规则字段的输入控件：草稿统一是字符串，换算在 `ruleFields.ts`。 */
const props = defineProps<{ def: RuleFieldDef; disabled: boolean; idPrefix?: string }>();

const model = defineModel<string>({ required: true });

const id = computed(() => `${props.idPrefix ?? "rule"}-${props.def.field}`);
const picked = computed(() => new Set(model.value.split(",").filter((key) => key !== "")));

/** 勾选动作：按目录顺序写回，来回点不会被当成「改了」。 */
function toggleAction(key: string, on: boolean): void {
  const next = new Set(picked.value);
  if (on) {
    next.add(key);
  } else {
    next.delete(key);
  }
  model.value = (props.def.options ?? [])
    .map((option) => option.value)
    .filter((value) => next.has(value))
    .join(",");
}
</script>

<template>
  <input
    v-if="def.control === 'toggle'"
    :id="id"
    class="switch"
    type="checkbox"
    role="switch"
    :checked="model === 'on'"
    :disabled="disabled"
    @change="model = ($event.target as HTMLInputElement).checked ? 'on' : 'off'"
  />
  <select v-else-if="def.control === 'choice'" :id="id" v-model="model" :disabled="disabled">
    <option v-for="option in def.options" :key="option.value" :value="option.value">
      {{ option.label }}
    </option>
  </select>
  <div v-else-if="def.control === 'actions'" :id="id" class="flex flex-wrap gap-x-5 gap-y-1" role="group" :aria-label="def.label">
    <label v-for="option in def.options" :key="option.value" class="checkbox">
      <input
        type="checkbox"
        :checked="picked.has(option.value)"
        :disabled="disabled"
        @change="toggleAction(option.value, ($event.target as HTMLInputElement).checked)"
      />
      {{ option.label }}
    </label>
  </div>
  <textarea
    v-else-if="def.control === 'textarea' || def.control === 'lines'"
    :id="id"
    v-model="model"
    rows="3"
    :class="{ mono: def.control === 'lines' }"
    :disabled="disabled"
  />
  <DurationInput v-else-if="def.control === 'duration'" :id="id" v-model="model" :disabled="disabled" />
  <EscalationSteps v-else-if="def.control === 'steps'" :id="id" v-model="model" :disabled="disabled" />
  <span v-else-if="def.control === 'number'" class="number">
    <input :id="id" v-model="model" type="text" inputmode="numeric" size="8" :disabled="disabled" />
    {{ def.unit }}
  </span>
  <input
    v-else
    :id="id"
    v-model="model"
    type="text"
    :class="{ wide: true, mono: def.field === 'joinAnswerPattern' }"
    :disabled="disabled"
  />
</template>

<style scoped>
.wide {
  width: 100%;
}

.number {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
</style>
