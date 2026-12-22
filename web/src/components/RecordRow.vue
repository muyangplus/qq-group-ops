<script setup lang="ts">
import type { AdminApiEntityRef } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import PersonAvatar from "@/components/PersonAvatar.vue";

/**
 * `RecordList` 里的一条：头像、「谁 + 怎么了」（默认插槽）、说明（`text`）、
 * 时间和群（`meta`）、直接能点的操作（`actions`）。
 */
defineProps<{ userId: string; person: AdminApiEntityRef | undefined }>();
</script>

<template>
  <PersonAvatar :id="userId" :entity="person" class="record-avatar" />
  <div class="record-main">
    <p class="record-title">
      <EntityLabel class="font-bold" :entity="person" :fallback="userId" :details="false" />
      <slot />
    </p>
    <p v-if="$slots['text']" class="record-text"><slot name="text" /></p>
  </div>
  <p class="record-meta"><slot name="meta" /></p>
  <div class="record-actions row-actions"><slot name="actions" /></div>
</template>
