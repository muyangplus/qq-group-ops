<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";

import {
  adminApi,
  type AdminApiFormDetail,
  type AdminApiFormInput,
  type AdminApiFormItem,
  type AdminApiFormResult,
  type AdminApiFormsView,
} from "@/api/admin";
import GroupSelect from "@/components/GroupSelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useQuerySync } from "@/composables/useQuerySync";
import { useTask } from "@/composables/useTask";
import { useScopeStore } from "@/stores/scope";
import { GROUP_ADMIN_LEVEL } from "@/stores/session";
import FormEditor from "@/views/forms/FormEditor.vue";
import FormRow from "@/views/forms/FormRow.vue";
import FormSubmissions from "@/views/forms/FormSubmissions.vue";

/**
 * 信息收集表：建表、发到群里、看内容、导出。
 *
 * 与机器人 `/form` 同一份数据；收到的内容含个人信息，只有本群群管理员（130）能看。
 */
const { groupsAt } = useGroupScope();
const manageableGroups = computed(() => groupsAt(GROUP_ADMIN_LEVEL));
const groupFilter = ref(
  useScopeStore().initial(manageableGroups.value, manageableGroups.value[0] ?? ""),
);

const view = ref<AdminApiFormsView | null>(null);
const error = ref("");
/** 写操作的回执；失败原因也走这里（`error` 只留给列表加载失败）。 */
const notice = ref("");
const noticeOk = ref(true);

function report(text: string, ok: boolean): void {
  notice.value = text;
  noticeOk.value = ok;
}

const { pending: loading, run: runLoad } = useTask((text) => {
  error.value = text;
});
const { pending: busy, run: runWrite } = useTask((text) => report(text, false));

async function load(): Promise<void> {
  if (groupFilter.value === "") {
    view.value = null;
    error.value = "你名下没有达到群管理员（130）的群，用不了收集表。";
    return;
  }
  await runLoad(async () => {
    view.value = await adminApi.forms(groupFilter.value);
    error.value = "";
  });
}

useQuerySync({ group: groupFilter }, { reload: switchGroup, allowed: { group: manageableGroups.value } });
onMounted(load);

function switchGroup(): void {
  editing.value = null;
  detail.value = null;
  notice.value = "";
  void load();
}

/** 停止几天后删，写给人看。 */
const retentionText = computed(() => {
  const days = view.value?.retentionDays ?? 0;
  return days > 0
    ? `停止收集 ${days} 天后，表和收到的内容会自动删除，要留着请先导出。`
    : "现在的设置是不自动删除，用完请手动删掉。";
});

// —— 新建 / 修改
const editing = ref<AdminApiFormItem | null>(null);
const editor = useTemplateRef<InstanceType<typeof FormEditor>>("editor");

function startEdit(item: AdminApiFormItem): void {
  editing.value = item;
  notice.value = "";
  editor.value?.focus();
}

async function save(input: AdminApiFormInput): Promise<void> {
  await runWrite(async () => {
    const result = editing.value
      ? await adminApi.updateForm(editing.value.code, input)
      : await adminApi.createForm(groupFilter.value, input);
    editing.value = null;
    editor.value?.reset();
    report(result.message, result.ok);
    await load();
  });
}

// —— 收到的内容
const detail = ref<AdminApiFormDetail | null>(null);

async function open(item: AdminApiFormItem): Promise<void> {
  if (detail.value?.form.code === item.code) {
    detail.value = null;
    return;
  }
  await runWrite(async () => {
    detail.value = await adminApi.form(item.code);
  });
}

// —— 发到群里 / 停止 / 删除都先确认
type Action = "send" | "close" | "remove";
const pendingAction = ref<{ action: Action; item: AdminApiFormItem } | null>(null);

const ACTIONS: Record<
  Action,
  {
    title: string;
    confirm: string;
    run: (code: string) => Promise<Pick<AdminApiFormResult, "ok" | "message">>;
  }
> = {
  send: { title: "发到群里？", confirm: "确认发送", run: adminApi.sendForm },
  close: { title: "停止收集？", confirm: "停止收集", run: adminApi.closeForm },
  remove: { title: "删除这张表？", confirm: "确认删除", run: adminApi.removeForm },
};

async function confirmAction(): Promise<void> {
  const target = pendingAction.value;
  if (!target) {
    return;
  }
  const { code } = target.item;
  await runWrite(async () => {
    const result = await ACTIONS[target.action].run(code);
    report(result.message, result.ok);
    if (target.action === "remove") {
      if (editing.value?.code === code) {
        editing.value = null;
      }
      if (detail.value?.form.code === code) {
        detail.value = null;
      }
    }
    await load();
  });
  pendingAction.value = null;
}
</script>

<template>
  <section>
    <PageHead title="收集表" sub="不办活动也能收集信息。成员在私信里填写，只有本群群管理员和平台超管能看到。">
      <GroupSelect
        id="form-group"
        v-model="groupFilter"
        :group-ids="manageableGroups"
        @change="switchGroup"
      />
      <RefreshButton :busy="loading" @click="load" />
      <template #help>
        <p>
          新建后点「发到群里」，群里会出现一张带「填写」按钮的卡片，成员点了以后在私信里一题一题回答。
          没加过机器人的成员要先私信机器人一次。
        </p>
        <p>每人一份，截止前可以重填，随时可以撤回。QQ 不提供成员名单，所以拿到编号的人都能填。</p>
        <p>{{ retentionText }}</p>
      </template>
    </PageHead>

    <PageFeedback :error="error" :loading="loading" :empty="view === null" />
    <p v-if="notice" id="form-notice" :class="noticeOk ? 'ok' : 'error'" role="status">
      {{ notice }}
    </p>

    <template v-if="view">
      <p v-if="view.items.length === 0" class="panel placeholder">
        这个群还没有收集表，在下面新建一张。
      </p>
      <div v-else class="panel">
        <ul id="form-list" class="queue">
          <li v-for="item in view.items" :key="item.code">
            <FormRow
              :item="item"
              :busy="busy"
              :opened="detail?.form.code === item.code"
              @open="open(item)"
              @edit="startEdit(item)"
              @send="pendingAction = { action: 'send', item }"
              @close="pendingAction = { action: 'close', item }"
              @remove="pendingAction = { action: 'remove', item }"
            />
            <FormSubmissions v-if="detail?.form.code === item.code" :detail="detail" />
          </li>
        </ul>
      </div>

      <FormEditor
        ref="editor"
        :editing="editing"
        :busy="busy"
        @save="save"
        @cancel="editing = null"
      />
    </template>

    <ModalDialog
      :open="pendingAction !== null"
      :title="pendingAction ? ACTIONS[pendingAction.action].title : ''"
      :confirm-text="pendingAction ? ACTIONS[pendingAction.action].confirm : ''"
      :danger="pendingAction?.action === 'remove'"
      :busy="busy"
      @close="pendingAction = null"
      @confirm="confirmAction"
    >
      <template v-if="pendingAction">
        <p v-if="pendingAction.action === 'send'">
          会立刻在群里发出「{{ pendingAction.item.title }}」的填写卡片。
        </p>
        <p v-else-if="pendingAction.action === 'close'">
          「{{ pendingAction.item.title }}」停止后不能再填，已收到的内容会保留。
        </p>
        <p v-else>
          「{{ pendingAction.item.title }}」和收到的 {{ pendingAction.item.count }} 份内容会一起删掉，不能恢复。
        </p>
      </template>
    </ModalDialog>
  </section>
</template>
