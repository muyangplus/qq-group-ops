<script setup lang="ts" generic="T">
import { computed } from "vue";

import { formatDay } from "@/lib/format";

/**
 * 一条条的记录（处罚、审计、投递……）：一条就是一句能直接读懂的话，不用对着表头看。
 *
 * 给了 `dateOf` 就按天分组，组名写「今天 / 昨天 / 12 月 20 日」，条目里只需写几点。
 * 每条的内容用 `RecordRow` 写。
 */
const props = defineProps<{
  items: T[];
  keyOf: (item: T, index: number) => string;
  /** 给读屏用的名字。 */
  label: string;
  dateOf?: (item: T) => string;
  /** 每条只有「详情」一个操作：不单独留一栏按钮的位置。 */
  compact?: boolean;
}>();

interface Entry {
  key: string;
  item: T;
  /** 这一天的第一条才有。 */
  day: string;
}

const entries = computed((): Entry[] => {
  let previous = "";
  return props.items.map((item, index) => {
    const day = props.dateOf ? formatDay(props.dateOf(item)) : "";
    const first = day !== previous;
    previous = day;
    return { key: props.keyOf(item, index), item, day: first ? day : "" };
  });
});
</script>

<template>
  <ul class="records panel" :class="{ compact }" :aria-label="label">
    <template v-for="entry in entries" :key="entry.key">
      <li v-if="entry.day" class="record-day">{{ entry.day }}</li>
      <li class="record"><slot :item="entry.item" /></li>
    </template>
  </ul>
</template>
