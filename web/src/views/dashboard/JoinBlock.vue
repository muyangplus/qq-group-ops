<script setup lang="ts">
import type { AdminApiPendingItem } from "@/api/admin";
import { entityLabel } from "@/lib/entity";
import { formatAgo } from "@/lib/format";
import { pinLeaving } from "@/lib/motion";
import { useQueueStore } from "@/stores/queue";
import DashBlock from "@/views/dashboard/DashBlock.vue";
import TodoRow from "@/views/dashboard/TodoRow.vue";
import JoinActions from "@/views/pending/JoinActions.vue";
import LeftBefore from "@/views/pending/LeftBefore.vue";
import ListCheck from "@/views/pending/ListCheck.vue";

/** 工作台：最早的几条入群申请，直接在这里通过或拒绝。 */
defineProps<{ items: AdminApiPendingItem[] | null; error: string }>();

const emit = defineEmits<{
  approve: [item: AdminApiPendingItem];
  reject: [item: AdminApiPendingItem];
}>();

const queue = useQueueStore();

function note(item: AdminApiPendingItem): string {
  const from = item.profile?.className || `群 ${entityLabel(item.group, item.groupId)}`;
  return `${from}，${formatAgo(item.createdAt)}`;
}
</script>

<template>
  <DashBlock
    title="入群申请"
    to="pending"
    link="全部申请"
    :count="queue.joins"
    :error="error"
    :loading="items === null"
    :empty="items?.length === 0 ? '没有待审批的申请。' : undefined"
  >
    <TransitionGroup tag="ul" name="list" class="relative" @before-leave="pinLeaving">
      <TodoRow
        v-for="item in items ?? []"
        :key="item.requestId"
        :user-id="item.userId"
        :person="item.applicant"
        :name="item.profile?.name"
        :note="note(item)"
        :reason="item.reason"
      >
        <template v-if="item.left || item.listCheck" #aside>
          <ListCheck :check="item.listCheck" />
          <LeftBefore :left="item.left" />
        </template>
        <JoinActions :item="item" @approve="emit('approve', item)" @reject="emit('reject', item)" />
      </TodoRow>
    </TransitionGroup>
  </DashBlock>
</template>
