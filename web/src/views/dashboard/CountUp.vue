<script setup lang="ts">
import { useCountUp } from "@/composables/useCountUp";

/** 一个会滚到新值的数字；还没有时显示「—」。 */
const props = defineProps<{ value: number | null }>();
const shown = useCountUp(() => props.value);
</script>

<template>
  <span>{{ shown ?? "—" }}</span>
</template>
