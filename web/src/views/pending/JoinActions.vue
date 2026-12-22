<script setup lang="ts">
import type { AdminApiPendingItem } from "@/api/admin";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";

/** 一条申请的「拒绝 / 通过」：要本群群管理员（130），不够就禁用并说明（服务端仍会 403）。 */
const props = defineProps<{
  item: AdminApiPendingItem;
  /** 显示键盘快捷键。 */
  keys?: boolean;
}>();

const emit = defineEmits<{ approve: []; reject: [] }>();

const session = useSessionStore();
const allowed = (): boolean => session.levelIn(props.item.groupId) >= GROUP_ADMIN_LEVEL;
</script>

<template>
  <button
    type="button"
    class="link danger"
    :disabled="!allowed()"
    :title="allowed() ? '' : '需要该群的群管理员（130）'"
    @click="emit('reject')"
  >
    拒绝<span v-if="keys" class="key">R</span>
  </button>
  <button
    type="button"
    :disabled="!allowed()"
    :title="allowed() ? '' : '需要该群的群管理员（130）'"
    @click="emit('approve')"
  >
    通过<span v-if="keys" class="key">A</span>
  </button>
</template>
