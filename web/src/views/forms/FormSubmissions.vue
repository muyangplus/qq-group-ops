<script setup lang="ts">
import type { AdminApiFormDetail } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import { formatDateTime, formatWhen, orDash } from "@/lib/format";

/** 一张表收到的内容：一人一行。 */
defineProps<{ detail: AdminApiFormDetail }>();
</script>

<template>
  <p v-if="detail.submissions.length === 0" class="placeholder">暂无填写记录。</p>
  <div v-else class="table-wrap submissions">
    <table class="table">
      <thead>
        <tr>
          <th>填写人</th>
          <th v-for="column in detail.columns" :key="column">{{ column }}</th>
          <th>时间</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="submission in detail.submissions" :key="submission.userId">
          <td class="nowrap">
            <EntityLabel :entity="submission.user" :fallback="submission.userId" :details="false" avatar />
          </td>
          <td v-for="(answer, index) in submission.answers" :key="index">{{ orDash(answer) }}</td>
          <td class="nowrap" :title="formatDateTime(submission.updatedAt)">{{ formatWhen(submission.updatedAt) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.submissions {
  margin-top: 12px;
  overflow-x: auto;
  border-radius: min(var(--radius), 16px);
  background: var(--sunken);
  animation: rise 0.2s var(--ease);
}

.submissions :deep(.entity) {
  flex-wrap: nowrap;
  align-items: center;
}

/* 手机上宁可横向滑动，也不要一行一个字。 */
.submissions th,
.submissions td {
  min-width: 6em;
}
</style>
