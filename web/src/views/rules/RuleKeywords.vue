<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { adminApi } from "@/api/admin";
import { useTask } from "@/composables/useTask";
import { skipText, splitWords } from "@/views/rules/ruleFields";
import type { RulesPage } from "@/views/rules/useRulesPage";

/**
 * 关键词逐条增删（`POST /api/rules/keywords`）：单条失败只进 `skipped`、不整批失败，
 * 所以必须把被跳过的词与原因如实列出来（已存在 / 不存在不会静默成功）。
 */
const props = defineProps<{ page: RulesPage }>();

const input = ref("");
/** 上一次增删的回执（含被跳过的词）。 */
const result = ref<{
  message: string;
  skipped: Array<{ word: string; reason: string }>;
} | null>(null);
const { pending: busy, run } = useTask((text) => props.page.fail(text));

/** 当前关键词表；顺序就是后端保存的顺序（trim、去重、按字典序）。 */
const keywords = computed((): string[] => {
  const value = props.page.valueOf("keywords");
  return Array.isArray(value)
    ? value.filter((word): word is string => typeof word === "string")
    : [];
});

/** 失败时只提示错误、**不**清空输入（重试还要用），成功后重新拉取规则视图。 */
async function change(action: "add" | "remove", words: string[]): Promise<void> {
  if (words.length === 0 || !props.page.canWrite) {
    return;
  }
  await run(async () => {
    const response = await adminApi.ruleKeywords(props.page.groupId, action, words);
    result.value = { message: response.message, skipped: response.skipped };
    props.page.clearError();
    if (action === "add") {
      input.value = "";
    }
    await props.page.load();
  });
}

/** 换群：输入与上一次的回执都不该跟着搬过去。 */
watch(
  () => props.page.groupId,
  () => {
    input.value = "";
    result.value = null;
  },
);
</script>

<template>
  <template v-if="page.view">
    <h2 class="section-title">关键词管理</h2>
    <p class="hint">
      关键词命中后按 <code>warning</code> / <code>mute</code> / <code>wordFilter</code> 等字段的动作处理。
      增删是<b>逐条</b>的：保存时自动 <code>trim</code>、去重、按字典序排列，单条最长 50 字；
      <b>已存在 / 不存在的词不会被静默忽略</b>，会作为「跳过」连原因一起列出来。
      门槛与改规则一致（本群群管理员 130；全局要平台超管 240）。
    </p>
    <p v-if="keywords.length === 0" class="hint">（未配置）</p>
    <ul v-else class="chips">
      <li v-for="word in keywords" :key="word" class="chip-with-action">
        <code>{{ word }}</code>
        <!-- 单个词直接删：删不存在的词后端会如实报「不存在」，不会假装成功 -->
        <button
          type="button"
          class="chip"
          :disabled="busy || !page.canWrite"
          :title="page.canWrite ? `删除关键词「${word}」` : page.writeDisabledReason"
          @click="change('remove', [word])"
        >
          删
        </button>
      </li>
    </ul>

    <div class="toolbar">
      <input
        v-model="input"
        type="text"
        placeholder="加词：一个或多个（逗号 / 顿号 / 空格分隔）"
        :disabled="busy || !page.canWrite"
      />
      <button
        type="button"
        :disabled="busy || !page.canWrite || splitWords(input).length === 0"
        :title="
          !page.canWrite
            ? page.writeDisabledReason
            : splitWords(input).length === 0
              ? '先填要加的词（可用逗号 / 顿号 / 空格分隔多个）'
              : '加词（可批量）'
        "
        @click="change('add', splitWords(input))"
      >
        加词
      </button>
    </div>
    <p v-if="!page.canWrite" class="hint">{{ page.writeDisabledReason }}；服务端仍会再判一次权限。</p>
    <p v-if="result" class="ok">
      {{ result.message }}
      <span v-if="result.skipped.length > 0" class="error">
        · 跳过 {{ result.skipped.length }} 个（{{ skipText(result.skipped) }}）
      </span>
    </p>
  </template>
</template>
