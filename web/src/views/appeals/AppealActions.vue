<script setup lang="ts">
import type { AdminApiAppealItem } from "@/api/admin";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 一条申诉的「驳回 / 撤销处罚」：要本群审核员（120，平台档已折算进 `levelIn`），
 * 不够就禁用并说明；真正能不能干由服务端判。
 */
const props = defineProps<{
  item: AdminApiAppealItem;
  /** 显示键盘快捷键。 */
  keys?: boolean;
}>();

const emit = defineEmits<{ approve: []; reject: [] }>();

const session = useSessionStore();
const allowed = (): boolean => session.levelIn(props.item.groupId) >= MODERATOR_LEVEL;
</script>

<template>
  <button
    type="button"
    class="link danger"
    :disabled="!allowed()"
    :title="allowed() ? '维持处罚，理由会私信申诉人' : '需要本群审核员（120）'"
    @click="emit('reject')"
  >
    驳回<span v-if="keys" class="key">R</span>
  </button>
  <button
    type="button"
    :disabled="!allowed()"
    :title="allowed() ? '撤销这条处罚' : '需要本群审核员（120）'"
    @click="emit('approve')"
  >
    通过<span v-if="keys" class="key">A</span>
  </button>
</template>
