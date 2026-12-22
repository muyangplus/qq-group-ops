<script setup lang="ts">
import type { AdminApiEntityRef } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import PersonAvatar from "@/components/PersonAvatar.vue";
import PersonLink from "@/components/PersonLink.vue";

/**
 * `RecordList` 里的一条：头像、「谁 + 怎么了」（默认插槽）、说明（`text`）、
 * 时间和群（`meta`）、直接能点的操作（`actions`）。
 *
 * 名字能点进「查人」；这个人不会有处罚、申请之类的记录时（例如审计的操作人）关掉 `link`。
 */
withDefaults(
  defineProps<{ userId: string; person: AdminApiEntityRef | undefined; link?: boolean }>(),
  { link: true },
);
</script>

<template>
  <PersonAvatar :id="userId" :entity="person" class="record-avatar" />
  <div class="record-main">
    <p class="record-title">
      <component :is="link ? PersonLink : 'span'" :user-id="link ? userId : undefined">
        <EntityLabel class="font-bold" :entity="person" :fallback="userId" :details="false" />
      </component>
      <slot />
    </p>
    <p v-if="$slots['text']" class="record-text"><slot name="text" /></p>
  </div>
  <p class="record-meta"><slot name="meta" /></p>
  <div class="record-actions row-actions"><slot name="actions" /></div>
</template>
