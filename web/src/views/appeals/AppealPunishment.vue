<script setup lang="ts">
import type { AdminApiAppealItem } from "@/api/admin";
import { readableActions } from "@/lib/duration";
import { formatDateTime } from "@/lib/format";

/** 申诉针对的那次处罚：罚了什么、为什么、当时说了什么，复核时不用另开处罚页对照。 */
defineProps<{ item: AdminApiAppealItem }>();
</script>

<template>
  <div v-if="item.punishment" class="case" :title="formatDateTime(item.punishment.createdAt)">
    <p>
      <span class="hint">当时的处罚</span> <b>{{ readableActions(item.punishment.actions) }}</b><template
        v-if="item.status === 'pending' && item.punishment.status === 'released'"
      >（已经解除）</template>
    </p>
    <p><span class="hint">原因</span> {{ item.punishment.ruleReason || "没有写" }}</p>
    <p>
      <span class="hint">原话</span>
      {{ item.punishment.messageExcerpt || "没有保留" }}
    </p>
  </div>
  <p v-else class="muted-text">那条处罚的记录已经不在了，看不到当时的原因。</p>
</template>

<style scoped>
.case {
  margin-bottom: 8px;
  padding: 10px 14px;
  border-radius: 12px;
  background: var(--sunken);
  overflow-wrap: anywhere;
}

.case .hint {
  margin-right: 6px;
}
</style>
