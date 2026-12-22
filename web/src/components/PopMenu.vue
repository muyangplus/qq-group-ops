<script setup lang="ts">
import { useTemplateRef } from "vue";

import AppIcon, { type IconName } from "@/components/AppIcon.vue";
import { useFloating } from "@/composables/useFloating";

/**
 * 点开的小菜单，默认是行尾的「更多」：不常用或危险的动作收在这里，内容写成一组 `<button>` / `<a>`。
 *
 * 放的不是动作（例如外观设置）就传 `plain`：不套菜单项样式，点里面也不收起。
 */
const props = withDefaults(
  defineProps<{ label?: string; icon?: IconName; text?: string; plain?: boolean }>(),
  { label: "更多操作", icon: "more", text: "", plain: false },
);

const { onToggle, close } = useFloating(
  useTemplateRef<HTMLDetailsElement>("details"),
  useTemplateRef<HTMLElement>("panel"),
);
</script>

<template>
  <details ref="details" class="pop-menu" @toggle="onToggle">
    <summary :aria-label="label" :title="label"><AppIcon :name="icon" />{{ text }}</summary>
    <div
      ref="panel"
      class="pop-panel"
      :class="{ 'menu-items': !plain }"
      @click="props.plain || close()"
    >
      <slot />
    </div>
  </details>
</template>
