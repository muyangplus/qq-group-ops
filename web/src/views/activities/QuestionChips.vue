<script setup lang="ts">
import { computed } from "vue";

import { toDrafts } from "@/views/activities/questionDraft";

/** 选项加起来不超过这么多字就直接列出来。 */
const SHORT = 14;

/** 已经定好的题目：一道一个小标签；选项少的列出来，多的只写几选一，鼠标移上去看。 */
const props = defineProps<{ questions: string }>();

const items = computed(() =>
  toDrafts(props.questions).map(({ label, options, optional }) => {
    const choices = options.split("/").map((option) => option.trim()).filter(Boolean);
    const notes = [
      ...(choices.length > 0
        ? [choices.join("").length <= SHORT ? choices.join(" / ") : `${choices.length} 选 1`]
        : []),
      ...(optional ? ["选填"] : []),
    ];
    return { label, title: choices.join(" / "), note: notes.join("，") };
  }),
);
</script>

<template>
  <span class="chips">
    <span v-for="(item, index) in items" :key="index" class="chip" :title="item.title || undefined">
      {{ item.label }}<span v-if="item.note" class="font-normal text-muted">{{ item.note }}</span>
    </span>
  </span>
</template>
