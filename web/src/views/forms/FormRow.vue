<script setup lang="ts">
import { adminApi, type AdminApiFormItem } from "@/api/admin";
import PopMenu from "@/components/PopMenu.vue";
import { entityLabel } from "@/lib/entity";
import { formatWhen } from "@/lib/format";
import QuestionChips from "@/views/activities/QuestionChips.vue";

/** 收集表列表的一行：基本信息、份数和操作；请求由页面发。 */
defineProps<{ item: AdminApiFormItem; busy: boolean; opened: boolean }>();

const emit = defineEmits<{
  open: [];
  edit: [];
  send: [];
  close: [];
  remove: [];
}>();
</script>

<template>
  <div class="row">
    <div>
      <p class="head">
        <span class="strong">{{ item.title }}</span>
        <span class="badge" :class="{ ok: item.open }">{{ item.open ? "收集中" : "已停止" }}</span>
        <code>{{ item.code }}</code>
      </p>
      <QuestionChips class="questions" :questions="item.questions" />
      <p class="muted-text">
        收到 <b class="count-text">{{ item.count }}</b> 份，{{ formatWhen(item.closedAt ?? item.endsAt) }}
        {{ item.closedAt ? "停止" : "截止" }}，{{ entityLabel(item.createdBy, item.createdBy.officialId) }} 新建
      </p>
    </div>
    <div class="actions">
      <button type="button" class="link" :disabled="busy" :aria-expanded="opened" @click="emit('open')">
        {{ opened ? "收起内容" : "查看内容" }}
      </button>
      <button v-if="item.open" type="button" class="link" :disabled="busy" @click="emit('send')">
        发送到群
      </button>
      <PopMenu>
        <a :href="adminApi.formExportUrl(item.code, false)" title="不含填写人，填空题仅显示「已填」">导出（不含个人信息）</a>
        <a :href="adminApi.formExportUrl(item.code, true)" title="含填写人和全部答案，会记入审计">导出完整内容</a>
        <button type="button" :disabled="busy" @click="emit('edit')">
          {{ item.open ? "修改" : "修改并重新开始" }}
        </button>
        <button v-if="item.open" type="button" :disabled="busy" @click="emit('close')">停止收集</button>
        <button type="button" class="danger" :disabled="busy" @click="emit('remove')">删除</button>
      </PopMenu>
    </div>
  </div>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) max-content;
  align-items: start;
  gap: 8px 24px;
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.questions {
  margin: 7px 0;
}

.count-text {
  color: var(--ink);
  font-size: 15px;
}

@media (max-width: 640px) {
  .row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
