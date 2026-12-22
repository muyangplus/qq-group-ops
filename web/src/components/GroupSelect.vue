<script setup lang="ts">
import { useSessionStore } from "@/stores/session";

/**
 * 群下拉：选项文本是展示名（群号 → 短码），`value` 仍是内部 `groupId` —— 发给后端的就是它。
 *
 * `id` / `disabled` / `title` / `@change` 直接写在组件上，会落到里面的 `<select>`；
 * `@change` 触发时 `v-model` 已经是新值。
 */
const model = defineModel<string>({ required: true });

defineProps<{
  groupIds: string[];
  /** 值为空串的首项文案（「全部群」「选择归属群」…）；不给就没有这一项。 */
  emptyLabel?: string | undefined;
}>();

const session = useSessionStore();
</script>

<template>
  <select v-model="model">
    <option v-if="emptyLabel !== undefined" value="">{{ emptyLabel }}</option>
    <option v-for="groupId in groupIds" :key="groupId" :value="groupId">
      {{ session.groupLabelIn(groupId) }}
    </option>
    <slot />
  </select>
</template>
