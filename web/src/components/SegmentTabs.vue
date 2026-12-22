<script setup lang="ts" generic="T extends string | number">
/** 一排互斥的筛选（状态、时间范围）：选项少时比下拉少点一下，当前选了什么也一直看得到。 */
const model = defineModel<T>({ required: true });

defineProps<{
  options: ReadonlyArray<{ value: T; label: string; count?: number }>;
  /** 给读屏用的名字，例如「状态」。 */
  label: string;
}>();

const emit = defineEmits<{ change: [] }>();

function pick(value: T): void {
  if (value !== model.value) {
    model.value = value;
    emit("change");
  }
}
</script>

<template>
  <div class="segments" role="group" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :aria-pressed="option.value === model"
      @click="pick(option.value)"
    >
      {{ option.label }}<span v-if="option.count" class="count">{{ option.count }}</span>
    </button>
  </div>
</template>
