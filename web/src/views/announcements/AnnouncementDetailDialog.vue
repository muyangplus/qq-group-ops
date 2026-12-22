<script setup lang="ts">
import type { AdminApiAnnouncementItem } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { formatDateTime } from "@/lib/format";
import { useSessionStore } from "@/stores/session";

/**
 * 一条定时发言的详情：完整 id / 内部任务 id 只在这里出现（正文只出群号 → 短码）。
 *
 * 用**弹窗**而不是行内折叠（`<details>`）：折叠区在表格单元格里展开时，
 * 会把那一列的宽度顶开、整行跟着重排，页面看起来就「错乱」了（真机反馈）。
 */
defineProps<{ item: AdminApiAnnouncementItem | null }>();

const emit = defineEmits<{ close: [] }>();

const session = useSessionStore();
</script>

<template>
  <ModalDialog
    :open="item !== null"
    title="定时发言详情"
    confirm-text="关闭"
    @close="emit('close')"
    @confirm="emit('close')"
  >
    <dl v-if="item" class="facts">
      <dt>群</dt>
      <dd>{{ session.groupLabelIn(item.groupId) }}</dd>
      <dt>群 ID</dt>
      <dd>{{ item.groupId }}</dd>
      <dt>任务 ID</dt>
      <dd>{{ item.id }}</dd>
      <dt>时间表</dt>
      <dd>
        <code>{{ item.cron }}</code>
        <span v-if="item.cronError" class="error">
          {{ item.cronError }}
        </span>
      </dd>
      <dt>配置者</dt>
      <dd>{{ item.createdBy.officialId }}</dd>
      <dt>最后修改</dt>
      <dd>{{ formatDateTime(item.updatedAt) }}</dd>
      <dt>上次触发</dt>
      <dd>{{ item.lastFiredAt ?? "（还没触发过）" }}</dd>
    </dl>
  </ModalDialog>
</template>
