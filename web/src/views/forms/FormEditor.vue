<script setup lang="ts">
import { ref, useTemplateRef, watch } from "vue";

import type { AdminApiFormInput, AdminApiFormItem } from "@/api/admin";
import { formatDateTime } from "@/lib/format";
import { scrollToTop } from "@/lib/motion";
import QuestionEditor from "@/views/activities/QuestionEditor.vue";

/** 新建 / 修改收集表；题目写法和校验都在服务端，错误原因由页面显示。 */
const props = defineProps<{ editing: AdminApiFormItem | null; busy: boolean }>();
const emit = defineEmits<{ save: [input: AdminApiFormInput]; cancel: [] }>();

const DAY_MS = 86_400_000;
const MAX_FORM_QUESTIONS = 10;

/** `<input type="datetime-local">` 认的写法（浏览器所在时区）。 */
const toLocalInput = (time: string | number): string =>
  formatDateTime(time).slice(0, 16).replace(" ", "T");
const weekLater = (): string => toLocalInput(Date.now() + 7 * DAY_MS);

const title = ref("");
const intro = ref("");
const questions = ref("");
const endsAt = ref(weekLater());
/** 换一份初值就换一个编号，让题目编辑框重新读。 */
const round = ref(0);
const panel = useTemplateRef<HTMLElement>("panel");

function reset(): void {
  const item = props.editing;
  title.value = item?.title ?? "";
  intro.value = item?.intro ?? "";
  // 已经停止的，默认再收一周
  endsAt.value = item?.open ? toLocalInput(item.endsAt) : weekLater();
  round.value += 1;
}

watch(() => props.editing, reset);

defineExpose({
  reset,
  focus: () => scrollToTop(panel.value),
});

function submit(): void {
  emit("save", {
    title: title.value.trim(),
    intro: intro.value.trim(),
    // 编辑框没写题目时给的是 `clear`，收集表至少要一道题
    questions: questions.value === "clear" ? "" : questions.value,
    endsAt: new Date(endsAt.value).toISOString(),
  });
}
</script>

<template>
  <section ref="panel" class="panel pad">
    <h2 class="panel-title">{{ editing ? `修改「${editing.title}」` : "新建一张" }}</h2>
    <p v-if="editing && editing.count > 0" class="muted-text">
      已经收到 {{ editing.count }} 份。改题目不影响已收到的内容，也不会让他们重新填。
    </p>
    <form id="form-editor" class="form" @submit.prevent="submit">
      <span class="field short">
        <label for="form-title">标题</label>
        <input id="form-title" v-model="title" maxlength="40" required placeholder="班服尺码登记" />
      </span>
      <span class="field short">
        <label for="form-ends">截止时间</label>
        <input id="form-ends" v-model="endsAt" type="datetime-local" required />
      </span>
      <span class="field">
        <label for="form-intro">说明（可不填）</label>
        <textarea
          id="form-intro"
          v-model="intro"
          rows="2"
          maxlength="200"
          placeholder="收来做什么用，填写的人会看到"
        />
      </span>
      <div class="field">
        <span>题目（最多 {{ MAX_FORM_QUESTIONS }} 道）</span>
        <QuestionEditor
          :key="round"
          v-model="questions"
          :current="editing?.questions ?? ''"
          :disabled="busy"
          :max="MAX_FORM_QUESTIONS"
        >
          <template #hint>填写选项就是选择题。</template>
        </QuestionEditor>
      </div>
      <div class="actions">
        <button type="submit" :disabled="busy">{{ editing ? "保存修改" : "新建" }}</button>
        <button v-if="editing" type="button" class="link" @click="emit('cancel')">取消修改</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.form {
  display: grid;
  gap: 14px 18px;
  margin-top: 12px;
}

/* 宽屏上标题和截止时间排一行，不用一格占满整屏 */
@media (min-width: 861px) {
  .form {
    grid-template-columns: minmax(0, 1fr) 260px;
  }

  .form > :not(.short) {
    grid-column: 1 / -1;
  }

  .form > .short:first-child {
    grid-column: 1;
  }
}
</style>
