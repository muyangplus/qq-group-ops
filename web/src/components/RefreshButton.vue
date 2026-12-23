<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";

/** 页头的「刷新」：加载时图标在转；手机上只留图标，省出一行。 */
defineProps<{ busy?: boolean }>();
</script>

<template>
  <button type="button" class="link refresh" :disabled="busy" title="刷新">
    <AppIcon name="refresh" :size="16" :class="{ spinning: busy }" /><span>刷新</span>
  </button>
</template>
