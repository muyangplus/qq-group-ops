<script setup lang="ts">
import { useTemplateRef } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import { useFloating } from "@/composables/useFloating";

/** 行尾的「更多」菜单：不常用或危险的动作收在这里，内容写成一组 `<button>` / `<a>`。 */
withDefaults(defineProps<{ label?: string }>(), { label: "更多操作" });

const { onToggle, close } = useFloating(
  useTemplateRef<HTMLDetailsElement>("details"),
  useTemplateRef<HTMLElement>("panel"),
);
</script>

<template>
  <details ref="details" class="pop-menu" @toggle="onToggle">
    <summary :aria-label="label" :title="label"><AppIcon name="more" /></summary>
    <div ref="panel" class="pop-panel" @click="close"><slot /></div>
  </details>
</template>
