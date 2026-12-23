<script setup lang="ts">
import { ref, watch } from "vue";

import { adminApi, type AdminApiJoinListResult, type AdminApiJoinListView } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import { formatDateTime } from "@/lib/format";
import JoinListImport from "@/views/rules/JoinListImport.vue";
import KeepDays from "@/views/rules/KeepDays.vue";
import type { RulesPage } from "@/views/rules/useRulesPage";

/** 本群名单：导入、改删除时间、删除。只有本群群管理员能打开，也只看得到数量。 */
const props = defineProps<{ page: RulesPage }>();

/** 班级太多时先列这么多。 */
const CLASSES_SHOWN = 12;

const view = ref<AdminApiJoinListView | null>(null);
const error = ref("");
const notice = ref("");
const { run: runLoad } = useTask((text) => {
  error.value = text;
});

async function load(): Promise<void> {
  view.value = null;
  error.value = notice.value = "";
  dialog.value = null;
  const group = props.page.groupId;
  if (props.page.isGlobal || !props.page.canEdit) {
    return;
  }
  await runLoad(async () => {
    const loaded = await adminApi.joinList(group);
    // 等的时候已经切到别的群了
    if (group === props.page.groupId) {
      view.value = loaded;
    }
  });
}

const dialog = ref<"import" | "keep" | "remove" | null>(null);
const keepDays = ref(30);
const { pending: busy, run } = useTask((text) => {
  error.value = text;
});

function open(kind: "import" | "keep" | "remove"): void {
  error.value = notice.value = "";
  keepDays.value = 30;
  dialog.value = kind;
}

function done(result: AdminApiJoinListResult): void {
  view.value = result;
  notice.value = result.message;
  error.value = "";
  dialog.value = null;
}

const keep = (): Promise<void> =>
  run(async () => done(await adminApi.keepJoinList(props.page.groupId, keepDays.value)));
const remove = (): Promise<void> =>
  run(async () => done(await adminApi.removeJoinList(props.page.groupId)));

watch(() => [props.page.groupId, props.page.canEdit], load, { immediate: true });
</script>

<template>
  <div v-if="page.canEdit && !page.isGlobal" id="join-list" class="join-list">
    <div class="head">
      <h3>本群名单</h3>
      <span class="hint">拿申请里的姓名和班级来核对；导入后在后台和群里都看不到里面的人，只有数量</span>
    </div>
    <p v-if="error && dialog === null" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" class="ok" role="status">{{ notice }}</p>

    <template v-if="view?.list">
      <p>
        共 <b>{{ view.list.total }}</b> 人，<b>{{ formatDateTime(view.list.deleteAt).slice(0, 16) }}</b>
        自动删除
        <span class="muted-text">
          · <EntityLabel :entity="view.list.uploadedBy" fallback="—" :details="false" />
          {{ formatDateTime(view.list.uploadedAt).slice(0, 16) }} 导入
        </span>
      </p>
      <ul class="chips" aria-label="各班人数">
        <li v-for="item in view.list.classes.slice(0, CLASSES_SHOWN)" :key="item.className" class="chip">
          {{ item.className || "没写班级" }} {{ item.count }} 人
        </li>
        <li v-if="view.list.classes.length > CLASSES_SHOWN" class="chip hint">
          另有 {{ view.list.classes.length - CLASSES_SHOWN }} 个班
        </li>
      </ul>
    </template>
    <p v-else-if="view" class="hint">还没有名单，或者已经到期删除。</p>

    <div v-if="view" class="buttons">
      <button type="button" class="link" @click="open('import')">
        {{ view.list ? "换一份名单" : "导入名单" }}
      </button>
      <template v-if="view.list">
        <button type="button" class="link" @click="open('keep')">改删除时间</button>
        <button type="button" class="link danger" @click="open('remove')">删除名单</button>
      </template>
    </div>

    <JoinListImport
      v-if="view"
      :open="dialog === 'import'"
      :group-id="page.groupId"
      :group-name="page.groupName"
      :replacing="view.list !== null"
      :max-entries="view.maxEntries"
      :max-keep-days="view.maxKeepDays"
      @close="dialog = null"
      @done="done"
    />
    <ModalDialog
      :open="dialog === 'keep'"
      title="改删除时间"
      confirm-text="保存"
      :busy="busy"
      :error="error"
      @close="dialog = null"
      @confirm="keep"
    >
      <KeepDays id="join-list-keep" v-model="keepDays" :max="view?.maxKeepDays ?? 180" />
    </ModalDialog>
    <ModalDialog
      :open="dialog === 'remove'"
      title="删除这份名单？"
      confirm-text="删除"
      danger
      :busy="busy"
      :error="error"
      @close="dialog = null"
      @confirm="remove"
    >
      <p>
        {{ page.groupName }}的 {{ view?.list?.total }} 人会马上删掉，要用只能重新导入。
        开着「要在本群名单里」时，之后的申请会全部转人工。
      </p>
    </ModalDialog>
  </div>
</template>

<style scoped>
.join-list {
  display: grid;
  gap: 10px;
  padding: 16px 24px 20px;
  border-top: 1px solid var(--line);
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 10px;
}

.join-list h3 {
  margin: 0;
  font-size: inherit;
  font-weight: 400;
}

.join-list p {
  margin: 0;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 860px) {
  .join-list {
    padding: 14px;
  }
}
</style>
