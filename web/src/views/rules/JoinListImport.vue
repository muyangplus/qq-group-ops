<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { adminApi, type AdminApiJoinListResult } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import KeepDays from "@/views/rules/KeepDays.vue";
import {
  columnCount,
  decodeText,
  guessColumns,
  parseTable,
  pickEntries,
  type ListColumns,
} from "@/views/rules/joinListTable";

/** 导入名单：表格在浏览器里拆，只把姓名和班级两列提交上去。 */
const props = defineProps<{
  open: boolean;
  groupId: string;
  groupName: string;
  replacing: boolean;
  maxEntries: number;
  maxKeepDays: number;
}>();
const emit = defineEmits<{ close: []; done: [result: AdminApiJoinListResult] }>();

/** 预览几行，够看出列对不对就行。 */
const PREVIEW_ROWS = 3;

const text = ref("");
const keepDays = ref(30);
const error = ref("");
const columns = ref<ListColumns>({ header: false, name: -1, className: -1 });

const rows = computed(() => parseTable(text.value));
watch(rows, (value) => {
  columns.value = guessColumns(value);
});

/** 每次打开都从空的开始；关掉后也不留着粘贴过的内容。 */
watch(
  () => props.open,
  () => {
    text.value = error.value = "";
    keepDays.value = 30;
  },
);

const columnNames = computed(() =>
  Array.from({ length: columnCount(rows.value) }, (_, at) => {
    const sample = rows.value[0]?.[at] ?? "";
    return `第 ${at + 1} 列${sample ? `（${sample}）` : ""}`;
  }),
);
const picked = computed(() => pickEntries(rows.value, columns.value));

async function pickFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) {
    return;
  }
  if (/\.xlsx?$/i.test(file.name)) {
    error.value = "无法读取 Excel 文件。请在 Excel 中选中姓名和班级两列，复制后粘贴到上方，或另存为 CSV。";
    return;
  }
  error.value = "";
  text.value = decodeText(await file.arrayBuffer());
}

const { pending: busy, run } = useTask((message) => {
  error.value = message;
});

async function submit(): Promise<void> {
  const { entries } = picked.value;
  error.value =
    rows.value.length === 0
      ? "请粘贴名单，或选择一个 CSV 文件。"
      : columns.value.name < 0
        ? "无法识别姓名所在列，请手动选择。"
        : entries.length > props.maxEntries
          ? `一份名单最多 ${props.maxEntries} 人，当前为 ${entries.length} 人。`
          : "";
  if (error.value !== "") {
    return;
  }
  await run(async () => {
    emit("done", await adminApi.importJoinList(props.groupId, entries, keepDays.value));
  });
}
</script>

<template>
  <ModalDialog
    :open="open"
    :title="replacing ? '更换名单' : '导入名单'"
    :confirm-text="picked.entries.length > 0 ? `导入 ${picked.entries.length} 人` : '导入'"
    :busy="busy"
    @close="emit('close')"
    @confirm="submit"
  >
    <p>
      导入到 {{ groupName }}。仅提交<b>姓名</b>和<b>班级</b>，学号等其他列仅保留在浏览器中。{{
        replacing ? "原名单将被完全替换。" : ""
      }}
    </p>
    <span class="field">
      <label for="join-list-text">从 Excel 复制后粘贴，每行一人</label>
      <textarea
        id="join-list-text"
        v-model="text"
        rows="5"
        spellcheck="false"
        autocomplete="off"
        :disabled="busy"
        placeholder="姓名	班级"
      />
    </span>
    <span class="field">
      <label for="join-list-file">或选择 CSV 文件</label>
      <input
        id="join-list-file"
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        :disabled="busy"
        @change="pickFile"
      />
    </span>

    <template v-if="rows.length > 0">
      <div class="pair">
        <span class="field">
          <label for="join-list-name">姓名列</label>
          <select id="join-list-name" v-model="columns.name">
            <option :value="-1" disabled>请选择</option>
            <option v-for="(label, at) in columnNames" :key="at" :value="at">{{ label }}</option>
          </select>
        </span>
        <span class="field">
          <label for="join-list-class">班级列</label>
          <select id="join-list-class" v-model="columns.className">
            <option :value="-1">无班级列，仅核对姓名</option>
            <option v-for="(label, at) in columnNames" :key="at" :value="at">{{ label }}</option>
          </select>
        </span>
      </div>
      <label class="checkbox">
        <input v-model="columns.header" type="checkbox" />
        首行为表头，不计入名单
      </label>
      <p v-if="columns.name >= 0" id="join-list-preview" class="muted-text">
        前几行：<template v-for="(entry, at) in picked.entries.slice(0, PREVIEW_ROWS)" :key="at"
          >{{ at > 0 ? "；" : "" }}{{ entry.name }}，{{ entry.className || "未填写班级" }}</template
        >
        <template v-if="picked.skipped > 0">（{{ picked.skipped }} 行没有姓名，将跳过）</template>
      </p>
    </template>

    <KeepDays id="join-list-days" v-model="keepDays" :max="maxKeepDays" />
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </ModalDialog>
</template>

<style scoped>
.pair {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 0 14px;
}

textarea {
  width: 100%;
}
</style>
