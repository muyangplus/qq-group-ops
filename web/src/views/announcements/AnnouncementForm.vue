<script setup lang="ts">
import type { AnnouncementDraft } from "@/views/announcements/announcementDraft";

/** 新建 / 修改一条定时发言的表单；校验在 `announcementDraft.ts`，请求由页面发。 */
defineProps<{
  /** 正在改已有的一条（否则是新建）。 */
  editing: boolean;
  busy: boolean;
}>();

const draft = defineModel<AnnouncementDraft>("draft", { required: true });

const emit = defineEmits<{ submit: []; cancel: [] }>();
</script>

<template>
  <div class="section-title">
    {{ editing ? "修改这一条" : "新建一条" }}
  </div>
  <form id="announcement-form" class="form" @submit.prevent="emit('submit')">
    <label for="announcement-cron">时间表（cron 5 段）</label>
    <input id="announcement-cron" v-model="draft.cron" placeholder="0 9 * * * " />

    <label for="announcement-mode">形态</label>
    <select id="announcement-mode" v-model="draft.mode">
      <option value="text">纯文本（能 @ 人）</option>
      <option value="card">卡片（可用引用块与按钮）</option>
    </select>

    <label for="announcement-title">卡片标题</label>
    <input id="announcement-title" v-model="draft.title" placeholder="作业提醒" />

    <label for="announcement-text">正文</label>
    <textarea id="announcement-text" v-model="draft.text" rows="3" />

    <label for="announcement-quote">引用块（只对卡片形态有效）</label>
    <textarea id="announcement-quote" v-model="draft.quote" rows="2" />

    <label for="announcement-buttons">按钮（每行一个：<code>文字 指令</code>，最多 5 个）</label>
    <textarea
      id="announcement-buttons"
      v-model="draft.buttonsText"
      rows="2"
      placeholder="查看 /activity"
    />

    <label class="checkbox">
      <input id="announcement-reference" v-model="draft.reference" type="checkbox" />
      发送时引用回复上一条机器人消息（尽力而为：5 分钟内有才带得上）
    </label>

    <div class="actions">
      <button type="submit" :disabled="busy">
        {{ editing ? "保存修改" : "新建（默认停用）" }}
      </button>
      <button v-if="editing" type="button" class="link" @click="emit('cancel')">
        取消修改
      </button>
    </div>
  </form>
</template>

<style scoped>
.form {
  display: grid;
  gap: 0.4rem;
  max-width: 42rem;
}

.checkbox {
  display: flex;
  gap: 0.4rem;
  align-items: center;
}

.actions {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}
</style>
