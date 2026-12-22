<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from "vue";

import { adminApi, type AdminApiFaqItem, type AdminApiFaqResult } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PopMenu from "@/components/PopMenu.vue";
import { useTask } from "@/composables/useTask";
import { entityLabel } from "@/lib/entity";
import { formatDateTime } from "@/lib/format";

/** 私信常见问答：列表 + 新增 / 修改表单。校验在服务端，错误原因直接显示。 */
const faqs = ref<AdminApiFaqItem[] | null>(null);
const error = ref("");
const notice = ref("");
const noticeOk = ref(true);

const { pending: loading, run: runLoad } = useTask((text) => {
  error.value = text;
});
const { pending: busy, run: runWrite } = useTask((text) => {
  notice.value = text;
  noticeOk.value = false;
});

async function load(): Promise<void> {
  await runLoad(async () => {
    faqs.value = await adminApi.faqs();
    error.value = "";
  });
}

onMounted(load);
defineExpose({ load });

function applyResult(result: AdminApiFaqResult): void {
  faqs.value = result.faqs;
  notice.value = result.message;
  noticeOk.value = true;
}

// —— 表单：`editingId` 有值 = 在改这一条
const editingId = ref("");
const question = ref("");
const keywords = ref("");
const answer = ref("");
const form = useTemplateRef<HTMLElement>("form");

function resetForm(): void {
  editingId.value = "";
  question.value = "";
  keywords.value = "";
  answer.value = "";
}

function startEdit(item: AdminApiFaqItem): void {
  editingId.value = item.id;
  question.value = item.question;
  keywords.value = item.keywords.join("、");
  answer.value = item.answer;
  notice.value = "";
  form.value?.scrollIntoView?.({ block: "start" });
}

async function submit(): Promise<void> {
  const input = {
    question: question.value.trim(),
    // 顿号、逗号、换行都认；空格留给「校外 访问」这种写法
    keywords: keywords.value
      .split(/[、，,；;\n]+/u)
      .map((word) => word.trim())
      .filter((word) => word !== ""),
    answer: answer.value.trim(),
  };
  await runWrite(async () => {
    applyResult(
      editingId.value === ""
        ? await adminApi.createFaq(input)
        : await adminApi.updateFaq(editingId.value, input),
    );
    resetForm();
  });
}

async function toggle(item: AdminApiFaqItem): Promise<void> {
  await runWrite(async () => {
    applyResult(await adminApi.updateFaq(item.id, { enabled: !item.enabled }));
  });
}

const removeTarget = ref<AdminApiFaqItem | null>(null);

async function confirmRemove(): Promise<void> {
  const target = removeTarget.value;
  if (!target) {
    return;
  }
  await runWrite(async () => {
    applyResult(await adminApi.removeFaq(target.id));
    if (editingId.value === target.id) {
      resetForm();
    }
  });
  removeTarget.value = null;
}
</script>

<template>
  <section>
    <h2 class="heading">常见问答</h2>
    <PageFeedback :error="error" :loading="loading" :empty="faqs === null" />
    <p v-if="notice" id="faq-notice" :class="noticeOk ? 'ok' : 'error'" role="status">
      {{ notice }}
    </p>

    <template v-if="faqs">
      <p v-if="faqs.length === 0" class="panel placeholder">
        还没有问答，在下面写第一条。
      </p>
      <div v-else class="panel">
        <ul id="faq-list" class="queue">
          <li v-for="item in faqs" :key="item.id" class="faq">
            <div>
              <p class="head">
                <span class="strong">{{ item.question }}</span>
                <span v-if="!item.enabled" class="badge">已停用</span>
              </p>
              <p class="answer">{{ item.answer }}</p>
              <p class="muted-text">
                <template v-if="item.keywords.length > 0">
                  提到「{{ item.keywords.join("」「") }}」时回答。
                </template>
                <template v-else>没有关键词，要问得一字不差才会回答。</template>
                {{ entityLabel(item.updatedBy, item.updatedBy.officialId) }}
                {{ formatDateTime(item.updatedAt) }} 改
              </p>
            </div>
            <div class="actions">
              <button type="button" class="link" :disabled="busy" @click="startEdit(item)">
                编辑
              </button>
              <PopMenu>
                <button type="button" :disabled="busy" @click="toggle(item)">
                  {{ item.enabled ? "停用" : "启用" }}
                </button>
                <button
                  type="button"
                  class="danger"
                  :disabled="busy"
                  @click="removeTarget = item"
                >
                  删除
                </button>
              </PopMenu>
            </div>
          </li>
        </ul>
      </div>

      <section ref="form" class="panel pad">
        <h2 class="panel-title">{{ editingId ? "修改这一条" : "新增一条" }}</h2>
        <form id="faq-form" class="form" @submit.prevent="submit">
          <span class="field">
            <label for="faq-question">问题</label>
            <input
              id="faq-question"
              v-model="question"
              maxlength="60"
              required
              placeholder="怎么报名活动？"
            />
          </span>
          <span class="field">
            <label for="faq-keywords">关键词（用顿号或逗号隔开）</label>
            <input id="faq-keywords" v-model="keywords" placeholder="报名、怎么参加" />
            <span class="muted-text">成员的话里出现任何一个就回答这条。每个至少 2 个字，写得越具体越不容易答错。</span>
          </span>
          <span class="field">
            <label for="faq-answer">回答</label>
            <textarea id="faq-answer" v-model="answer" rows="5" maxlength="1500" required />
          </span>
          <div class="actions">
            <button type="submit" :disabled="busy">
              {{ editingId ? "保存修改" : "新增" }}
            </button>
            <button v-if="editingId" type="button" class="link" @click="resetForm">
              取消修改
            </button>
          </div>
        </form>
      </section>
    </template>

    <ModalDialog
      :open="removeTarget !== null"
      title="删除这条问答？"
      confirm-text="确认删除"
      danger
      :busy="busy"
      @close="removeTarget = null"
      @confirm="confirmRemove"
    >
      <p>「{{ removeTarget?.question }}」删除后不能恢复。只是暂时不用的话，点「停用」就行。</p>
    </ModalDialog>
  </section>
</template>

<style scoped>
.heading {
  margin: 24px 0 10px;
  font-size: 1rem;
  font-weight: 600;
}

.faq {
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

.answer {
  margin: 2px 0;
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.form {
  display: grid;
  gap: 14px;
  margin-top: 12px;
}

@media (max-width: 640px) {
  .faq {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
