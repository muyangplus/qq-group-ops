<script setup lang="ts">
import type { AdminApiEntityRef } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import PersonAvatar from "@/components/PersonAvatar.vue";

/** 工作台里等处理的一条：谁、补充信息、理由；默认插槽放按钮，`aside` 放时限。 */
defineProps<{
  userId: string;
  person: AdminApiEntityRef | undefined;
  name?: string | undefined;
  /** 名字后面的灰字，例如「计科2301，2 分钟前」。 */
  note: string;
  reason: string;
  /** 放在窄栏里：按钮换到下一行。 */
  narrow?: boolean;
}>();
</script>

<template>
  <li class="todo" :class="{ narrow }">
    <PersonAvatar :id="userId" :name="name" :entity="person" />
    <div class="min-w-0">
      <p class="flex flex-wrap items-baseline gap-x-2">
        <span class="font-bold">
          <template v-if="name">{{ name }}</template>
          <EntityLabel v-else :entity="person" :fallback="userId" :details="false" />
        </span>
        <span class="min-w-0 truncate text-[13px] text-muted">{{ note }}</span>
        <span class="aside ml-auto flex flex-wrap justify-end gap-1.5 whitespace-nowrap text-[13px]"><slot name="aside" /></span>
      </p>
      <p class="truncate" :class="{ hint: !reason }" :title="reason">
        {{ reason || "没有填写理由" }}
      </p>
    </div>
    <div class="do"><slot /></div>
  </li>
</template>

<style scoped>
.todo {
  display: grid;
  width: 100%;
  grid-template-columns: max-content minmax(0, 1fr) max-content;
  align-items: center;
  gap: 4px 14px;
  padding: 12px 0;
  border-top: 1px solid var(--line);
}

.todo:first-child {
  border-top: 0;
}

.do {
  display: flex;
  gap: 8px;
}

.do :deep(button) {
  min-height: 34px;
  padding: 3px 15px;
}

.narrow {
  grid-template-columns: max-content minmax(0, 1fr);
}

.narrow .do {
  grid-column: 2;
  margin-top: 4px;
}

@media (max-width: 860px) {
  /* 放不下时换到下一行，靠左跟着名字 */
  .aside {
    justify-content: flex-start;
    margin-left: 0;
  }

  .todo {
    grid-template-columns: max-content minmax(0, 1fr);
    padding: 14px 0;
  }

  .todo .do {
    grid-column: 1 / -1;
    margin-top: 8px;
  }

  .do :deep(button) {
    flex: 1;
    min-height: 42px;
  }
}
</style>
