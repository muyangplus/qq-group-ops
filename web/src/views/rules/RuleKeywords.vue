<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { adminApi } from "@/api/admin";
import AppIcon from "@/components/AppIcon.vue";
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
  <div v-if="page.view" class="keywords">
    <div class="keywords-head">
      <h3>关键词</h3>
      <span class="hint">{{ keywords.length }} 个；添加、删除立即生效，无需另行保存</span>
    </div>
    <p v-if="keywords.length === 0" class="hint">暂无关键词。</p>
    <ul v-else class="chips">
      <li v-for="word in keywords" :key="word" class="chip">
        {{ word }}
        <!-- 单个词直接删：删不存在的词后端会如实报「不存在」，不会假装成功 -->
        <button
          type="button"
          :aria-label="`删除关键词「${word}」`"
          :disabled="busy || !page.canWrite"
          :title="page.canWrite ? `删除「${word}」` : page.writeDisabledReason"
          @click="change('remove', [word])"
        >
          <AppIcon name="close" />
        </button>
      </li>
    </ul>

    <form class="keywords-add" @submit.prevent="change('add', splitWords(input))">
      <input
        v-model="input"
        type="text"
        aria-label="要添加的关键词"
        placeholder="可一次添加多个，用逗号、顿号或空格分隔"
        :disabled="busy || !page.canWrite"
      />
      <button
        type="submit"
        class="link"
        :disabled="busy || !page.canWrite || splitWords(input).length === 0"
        :title="page.canWrite ? '' : page.writeDisabledReason"
      >
        添加
      </button>
    </form>
    <p v-if="result" class="ok">
      {{ result.message }}
      <span v-if="result.skipped.length > 0" class="error">
        跳过 {{ result.skipped.length }} 个（{{ skipText(result.skipped) }}）
      </span>
    </p>
  </div>
</template>

<style scoped>
.keywords {
  display: grid;
  gap: 10px;
  padding: 16px 24px 20px;
  border-top: 1px solid var(--line);
}

.keywords-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 10px;
}

.keywords h3 {
  margin: 0;
  font-size: inherit;
  font-weight: 400;
}

.keywords-add {
  display: flex;
  gap: 8px;
  max-width: 520px;
}

.keywords-add input {
  flex: 1;
  min-width: 0;
}

.keywords p.ok {
  margin: 0;
}

@media (max-width: 860px) {
  .keywords {
    padding: 14px;
  }
}
</style>
