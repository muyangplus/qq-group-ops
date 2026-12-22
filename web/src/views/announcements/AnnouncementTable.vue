<script setup lang="ts">
import type { AdminApiAnnouncementItem } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";

/** 定时发言列表；行内按钮只往外抛事件，请求与二次确认由页面处理。 */
defineProps<{ items: AdminApiAnnouncementItem[]; busy: boolean }>();

const emit = defineEmits<{
  toggle: [item: AdminApiAnnouncementItem];
  edit: [item: AdminApiAnnouncementItem];
  send: [item: AdminApiAnnouncementItem];
  remove: [item: AdminApiAnnouncementItem];
  detail: [item: AdminApiAnnouncementItem];
}>();

function nextTimesText(item: AdminApiAnnouncementItem): string {
  if (item.cronError !== undefined) {
    return `cron 有问题：${item.cronError}`;
  }
  return item.nextTimes.length > 0
    ? item.nextTimes.join("、")
    : "算不出来（这个 cron 的日期组合不存在，例如 2 月 30 日）";
}

function shapeOf(item: AdminApiAnnouncementItem): string {
  const parts = [item.mode === "card" ? "卡片" : "纯文本"];
  if (item.quote !== undefined) {
    parts.push("引用块");
  }
  if (item.buttons.length > 0) {
    parts.push(`${item.buttons.length} 个按钮`);
  }
  if (item.reference) {
    parts.push("引用回复");
  }
  return parts.join(" + ");
}
</script>

<template>
  <div class="table-wrap">
    <table id="announcement-list" class="table cards">
      <thead>
        <tr>
          <th>#</th>
          <th>状态</th>
          <th>时间表</th>
          <th>形态</th>
          <th>内容</th>
          <th>后五次执行时间</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(item, index) in items" :key="item.id">
          <td data-label="#">{{ index + 1 }}</td>
          <td data-label="状态">
            <span v-if="item.enabled" class="badge ok">已启用</span>
            <span v-else class="badge">已停用</span>
            <div v-if="item.lastFiredAt" class="hint">
              上次：{{ item.lastFiredAt }}
            </div>
          </td>
          <td data-label="时间表" class="nowrap">
            <code>{{ item.cron }}</code>
            <div v-if="item.cronError" class="error">{{ item.cronError }}</div>
          </td>
          <td data-label="形态">{{ shapeOf(item) }}</td>
          <td data-label="内容">
            <div class="nowrap">
              <b v-if="item.mode === 'card'">{{ item.title }}</b>
            </div>
            <div>{{ item.text }}</div>
            <div v-if="item.quote" class="hint">引用块：{{ item.quote }}</div>
            <div v-if="item.buttons.length > 0" class="hint">
              按钮：{{ item.buttons.map((button) => button.label).join("、") }}
            </div>
            <div class="hint">
              配置者：<EntityLabel :entity="item.createdBy" :fallback="item.createdBy.officialId" />
            </div>
          </td>
          <td data-label="后五次执行时间">{{ nextTimesText(item) }}</td>
          <td data-label="操作">
            <div class="row-actions">
              <button type="button" class="link" :disabled="busy" @click="emit('toggle', item)">
                {{ item.enabled ? "停用" : "启用" }}
              </button>
              <button type="button" class="link" :disabled="busy" @click="emit('edit', item)">
                编辑
              </button>
              <button type="button" class="link" :disabled="busy" @click="emit('send', item)">
                试发
              </button>
              <button
                type="button"
                class="link danger"
                :disabled="busy"
                @click="emit('remove', item)"
              >
                删除
              </button>
              <button type="button" class="link" @click="emit('detail', item)">
                详情
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
