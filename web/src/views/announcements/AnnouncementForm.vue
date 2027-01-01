<script setup lang="ts">
import { ref, useTemplateRef, watch } from "vue";

import SchedulePicker from "@/views/announcements/SchedulePicker.vue";
import { readImage, type AnnouncementDraft } from "@/views/announcements/announcementDraft";

/** 新建 / 修改一条定时发言的表单；校验在 `announcementDraft.ts`，请求由页面发。 */
defineProps<{
  /** 正在改已有的一条（否则是新建）。 */
  editing: boolean;
  busy: boolean;
  /** @全体成员的总开关开着没有。 */
  mentionAllowed: boolean;
}>();

const draft = defineModel<AnnouncementDraft>("draft", { required: true });

const emit = defineEmits<{ submit: []; cancel: [] }>();

const panel = useTemplateRef<HTMLElement>("panel");

/** 表单在列表下面：点「编辑」后滚过来，免得以为没反应。 */
function focus(): void {
  panel.value?.scrollIntoView?.({ block: "start" });
}

const imageError = ref("");

async function pickImage(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // 清掉选择：再选同一个文件也要触发 change
  input.value = "";
  if (!file) {
    return;
  }
  const target = draft.value;
  const image = await readImage(file);
  imageError.value = typeof image === "string" ? image : "";
  if (typeof image !== "string") {
    target.image = image;
  }
}

watch(draft, () => (imageError.value = ""));

defineExpose({ focus });
</script>

<template>
  <section ref="panel" class="panel pad">
    <h2 class="panel-title">{{ editing ? "修改" : "新建" }}</h2>
    <form id="announcement-form" class="form" @submit.prevent="emit('submit')">
      <div class="field">
        <span class="field-label">发送时间</span>
        <SchedulePicker v-model="draft.cron" />
      </div>

      <div class="pair">
        <span class="field">
          <label for="announcement-mode">形式</label>
          <select id="announcement-mode" v-model="draft.mode">
            <option value="text">纯文本（支持 @ 成员）</option>
            <option value="card">卡片（支持引用块和按钮）</option>
          </select>
        </span>
      </div>

      <span v-show="draft.mode === 'card'" class="field">
        <label for="announcement-title">卡片标题</label>
        <input id="announcement-title" v-model="draft.title" placeholder="作业提醒" />
      </span>

      <span class="field">
        <label for="announcement-text">正文</label>
        <textarea id="announcement-text" v-model="draft.text" rows="4" />
      </span>

      <div class="field">
        <label for="announcement-image">图片（选填，png 或 jpg，最大 5 MB）</label>
        <img v-if="draft.image.url" :src="draft.image.url" alt="待发送的图片" class="preview" />
        <div class="actions">
          <input
            id="announcement-image"
            type="file"
            accept="image/png,image/jpeg"
            :disabled="busy"
            @change="pickImage"
          />
          <button
            v-if="draft.image.url"
            type="button"
            class="link"
            :disabled="busy"
            @click="draft.image = { url: '' }"
          >
            移除图片
          </button>
        </div>
        <span v-if="imageError" id="announcement-image-error" class="error">{{ imageError }}</span>
        <span class="muted-text">图片作为单独一条消息，先于正文发送。</span>
      </div>

      <div v-show="draft.mode === 'card'" class="pair">
        <span class="field">
          <label for="announcement-quote">引用块（选填）</label>
          <textarea id="announcement-quote" v-model="draft.quote" rows="3" />
        </span>
        <span class="field">
          <label for="announcement-buttons">按钮（每行一个：<code>文字 指令</code>，最多 5 个）</label>
          <textarea
            id="announcement-buttons"
            v-model="draft.buttonsText"
            rows="3"
            placeholder="查看 /activity"
          />
        </span>
      </div>

      <label class="checkbox">
        <input id="announcement-reference" v-model="draft.reference" type="checkbox" />
        引用机器人的上一条消息（仅限 5 分钟内的消息）
      </label>

      <label class="checkbox">
        <input id="announcement-mention-all" v-model="draft.mentionAll" type="checkbox" />
        发送时 @全体成员（每群每天 1 次，机器人须为群管理员）
      </label>
      <p v-if="draft.mentionAll && !mentionAllowed" id="announcement-mention-off" class="warning">
        @全体成员总开关未开启，届时仅发送正文。全局超管测试通过后可在「配置」页开启。
      </p>

      <div class="actions">
        <button type="submit" :disabled="busy">
          {{ editing ? "保存修改" : "新建（默认停用）" }}
        </button>
        <button v-if="editing" type="button" class="link" @click="emit('cancel')">
          取消修改
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.form {
  display: grid;
  gap: 14px;
  margin-top: 12px;
}

.pair {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  align-items: start;
  gap: 14px;
}

#announcement-image {
  width: 100%;
  max-width: 320px;
  min-width: 0;
}

.preview {
  max-width: min(100%, 320px);
  max-height: 240px;
  object-fit: contain;
  justify-self: start;
}
</style>
