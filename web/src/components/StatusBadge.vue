<script setup lang="ts">
import { computed } from "vue";

import { statusText, type StatusKind } from "@/lib/status";

/** 状态标签：中文 + 颜色，原始状态码留在 `title` 里（排查 / 提 issue 时用得上）。 */
const props = defineProps<{ kind: StatusKind; value: string }>();

const text = computed(() => statusText(props.kind, props.value));
</script>

<template>
  <span class="badge" :class="text.tone" :title="value">{{ text.label }}</span>
</template>
