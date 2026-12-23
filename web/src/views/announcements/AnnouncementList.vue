<script setup lang="ts">
import type { AdminApiAnnouncementItem } from "@/api/admin";
import { announcementImageUrl } from "@/api/admin/announcements";
import DetailFold from "@/components/DetailFold.vue";
import PopMenu from "@/components/PopMenu.vue";
import { entityLabel } from "@/lib/entity";
import { formatDateTime } from "@/lib/format";
import { scheduleText } from "@/views/announcements/schedule";

/** 定时发言列表；行内按钮只往外抛事件，请求与二次确认由页面处理。 */
defineProps<{ items: AdminApiAnnouncementItem[]; busy: boolean }>();

const emit = defineEmits<{
  toggle: [item: AdminApiAnnouncementItem];
  edit: [item: AdminApiAnnouncementItem];
  send: [item: AdminApiAnnouncementItem];
  remove: [item: AdminApiAnnouncementItem];
}>();

function shapeOf(item: AdminApiAnnouncementItem): string {
  const parts = [item.mode === "card" ? "卡片" : "纯文本"];
  if (item.image) {
    parts.push("图片");
  }
  if (item.quote !== undefined) {
    parts.push("引用块");
  }
  if (item.buttons.length > 0) {
    parts.push(`${item.buttons.length} 个按钮`);
  }
  if (item.mentionAll) {
    parts.push("@全体");
  }
  if (item.reference) {
    parts.push("引用回复");
  }
  return parts.join(" + ");
}
</script>

<template>
  <div class="panel">
    <ul id="announcement-list" class="queue">
      <li v-for="item in items" :key="item.id" class="announcement">
        <div class="content">
          <p v-if="item.mode === 'card' && item.title" class="strong">{{ item.title }}</p>
          <p class="body">{{ item.text }}</p>
          <a v-if="item.image" :href="announcementImageUrl(item)" target="_blank" rel="noopener">
            <img :src="announcementImageUrl(item)" alt="随发言一起发的图片" class="thumb" loading="lazy" />
          </a>
          <p class="muted-text">{{ shapeOf(item) }}</p>
        </div>

        <div>
          <p class="state">
            <span v-if="item.enabled" class="badge ok">已启用</span>
            <span v-else class="badge">已停用</span>
            <span v-if="scheduleText(item.cron)" class="strong" :title="item.cron">{{ scheduleText(item.cron) }}</span>
            <code v-else>{{ item.cron }}</code>
          </p>
          <div v-if="item.cronError" class="error">时间表有问题：{{ item.cronError }}</div>
          <div v-else-if="item.nextTimes.length === 0" class="error">
            这个日期不存在，永远不会发（例如 2 月 30 日）
          </div>
          <template v-else>
            <p>{{ item.enabled ? "下次" : "启用后下次" }} {{ item.nextTimes[0] }}</p>
            <p v-if="item.nextTimes.length > 1" class="muted-text">
              之后 {{ item.nextTimes.slice(1).join("、") }}
            </p>
          </template>
        </div>

        <div class="actions">
          <button
            type="button"
            :class="{ link: item.enabled }"
            :disabled="busy"
            @click="emit('toggle', item)"
          >
            {{ item.enabled ? "停用" : "启用" }}
          </button>
          <button type="button" class="link" :disabled="busy" @click="emit('edit', item)">
            编辑
          </button>
          <!-- 完整 id 只在详情里出现 -->
          <DetailFold title="定时发言详情">
            <template v-if="item.quote">
              <dt>引用块</dt>
              <dd>{{ item.quote }}</dd>
            </template>
            <template v-if="item.buttons.length > 0">
              <dt>按钮</dt>
              <dd v-for="button in item.buttons" :key="button.label">
                {{ button.label }} <code>{{ button.command }}</code>
              </dd>
            </template>
            <dt>上次触发</dt>
            <dd>{{ item.lastFiredAt ?? "还没触发过" }}</dd>
            <dt>最后修改</dt>
            <dd>{{ formatDateTime(item.updatedAt) }}</dd>
            <dt>配置者</dt>
            <dd>{{ entityLabel(item.createdBy, item.createdBy.officialId) }}</dd>
            <dt>配置者 ID</dt>
            <dd class="mono">{{ item.createdBy.officialId }}</dd>
            <dt>群 ID</dt>
            <dd class="mono">{{ item.groupId }}</dd>
            <dt>任务 ID</dt>
            <dd class="mono">{{ item.id }}</dd>
          </DetailFold>
          <PopMenu>
            <button type="button" :disabled="busy" @click="emit('send', item)">试发</button>
            <button type="button" class="danger" :disabled="busy" @click="emit('remove', item)">
              删除
            </button>
          </PopMenu>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.announcement {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) max-content;
  align-items: start;
  gap: 8px 24px;
}

.state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  margin-bottom: 2px;
}

.body {
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.thumb {
  max-width: 160px;
  max-height: 96px;
  margin: 6px 0;
  object-fit: contain;
}

@media (max-width: 1080px) {
  .announcement {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
