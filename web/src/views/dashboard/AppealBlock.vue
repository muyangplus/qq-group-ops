<script setup lang="ts">
import type { AdminApiAppealItem } from "@/api/admin";
import { holdText } from "@/views/appeals/holdText";
import { entityLabel } from "@/lib/entity";
import { pinLeaving } from "@/lib/motion";
import { useQueueStore } from "@/stores/queue";
import DashBlock from "@/views/dashboard/DashBlock.vue";
import TodoRow from "@/views/dashboard/TodoRow.vue";
import AppealActions from "@/views/appeals/AppealActions.vue";

/** 工作台：快超时的几条申诉，直接在这里复核。 */
defineProps<{ items: AdminApiAppealItem[] | null; error: string; narrow?: boolean }>();

const emit = defineEmits<{
  approve: [item: AdminApiAppealItem];
  reject: [item: AdminApiAppealItem];
}>();

const queue = useQueueStore();
</script>

<template>
  <DashBlock
    title="申诉"
    to="appeals"
    link="全部申诉"
    :count="queue.appeals"
    :error="error"
    :loading="items === null"
    :empty="items?.length === 0 ? '没有待处理的申诉。' : undefined"
  >
    <TransitionGroup tag="ul" name="list" class="relative" @before-leave="pinLeaving">
      <TodoRow
        v-for="item in items ?? []"
        :key="item.appealId"
        :user-id="item.userId"
        :person="item.appellant"
        :note="`群 ${entityLabel(item.group, item.groupId)}`"
        :reason="item.reason"
        :narrow="narrow ?? false"
      >
        <template #aside>
          <span :class="item.overdue ? 'error font-bold' : 'hint'">{{ holdText(item) }}</span>
        </template>
        <AppealActions :item="item" @approve="emit('approve', item)" @reject="emit('reject', item)" />
      </TodoRow>
    </TransitionGroup>
  </DashBlock>
</template>
