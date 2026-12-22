<script setup lang="ts">
import type { AdminApiEntityRef } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import PersonAvatar from "@/components/PersonAvatar.vue";

/** 「谁、在哪个群、什么时候」这一行：头像 + 名字 + 群；默认插槽放在右边（时间、剩余时限）。 */
defineProps<{
  userId: string;
  person: AdminApiEntityRef | undefined;
  /** 资料里的姓名；没填过就显示 QQ 昵称和号码。 */
  name?: string | undefined;
  groupId: string;
  group: AdminApiEntityRef | undefined;
  large?: boolean;
}>();
</script>

<template>
  <span class="flex items-center gap-3">
    <PersonAvatar :id="userId" :name="name" :entity="person" :class="{ '!h-14 !w-14 !text-[21px]': large }" />
    <span class="min-w-0 flex-1 leading-snug">
      <span class="block font-bold" :class="large ? 'text-[22px]' : 'text-[16px]'">
        <template v-if="name">{{ name }}</template>
        <EntityLabel v-else :entity="person" :fallback="userId" :details="false" />
      </span>
      <!-- 放不下时整段换行，不从「群」和群号中间断开 -->
      <span class="flex flex-wrap gap-x-2.5 text-[13px] text-muted">
        <EntityLabel v-if="name" :entity="person" :fallback="userId" :details="false" />
        <span class="whitespace-nowrap">
          群 <EntityLabel :entity="group" :fallback="groupId" :details="false" />
        </span>
      </span>
    </span>
    <span class="flex-none self-start text-[13px] leading-6 text-muted"><slot /></span>
  </span>
</template>
