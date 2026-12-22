<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiAnnouncementItem,
  type AdminApiAnnouncementResult,
  type AdminApiAnnouncementsView,
} from "@/api/admin";
import GroupSelect from "@/components/GroupSelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useTask } from "@/composables/useTask";
import { GROUP_ADMIN_LEVEL } from "@/stores/session";
import AnnouncementDetailDialog from "@/views/announcements/AnnouncementDetailDialog.vue";
import AnnouncementForm from "@/views/announcements/AnnouncementForm.vue";
import AnnouncementTable from "@/views/announcements/AnnouncementTable.vue";
import {
  draftFromItem,
  draftToRequest,
  emptyDraft,
} from "@/views/announcements/announcementDraft";

/**
 * 定时发言（TODO §5「已发版」；口径见 docs/DECISIONS.md 的 ADR-0062）。
 *
 * 三条要点：
 * - **默认关闭**：新建出来的任务是停用状态，要显式「启用」才会发；平台上还有一层总开关；
 * - **时间表是标准 cron 5 段**（本地时区），列表与表单都会回**后五次执行时间**，
 *   写错的话（段数不对 / 越界 / 2 月 30 日这种永不触发）当场就能看出来；
 * - 形态：`text` 走纯文本通道（能 @ 人），`card` 才支持**引用块与按钮**；
 *   按钮点击后等于发送对应指令，与手输走同一条权限路径。
 *
 * 写操作与群里 `/announce` 是**同一个领域服务**：校验、落库、发送、审计都同一份。
 */
const { groupsAt } = useGroupScope();
const manageableGroups = computed(() => groupsAt(GROUP_ADMIN_LEVEL));
const groupFilter = ref(manageableGroups.value[0] ?? "");

const view = ref<AdminApiAnnouncementsView | null>(null);
const error = ref("");
/** 写操作的回执；失败原因也走这里（`error` 只留给列表加载失败）。 */
const notice = ref("");

const { pending: loading, run: runLoad } = useTask((text) => {
  error.value = text;
});

async function load(): Promise<void> {
  if (groupFilter.value.length === 0) {
    view.value = null;
    error.value = "你名下没有达到群管理员（130）的群，配不了定时发言。";
    return;
  }
  await runLoad(async () => {
    view.value = await adminApi.announcements(groupFilter.value);
    error.value = "";
  });
}

onMounted(load);

function switchGroup(): void {
  resetForm();
  notice.value = "";
  void load();
}

const { pending: busy, run: runWrite } = useTask((text) => {
  notice.value = text;
});

/** 增 / 改 / 启停 / 删都会带回整份新列表：直接替换，不再拉一次。 */
function applyResult(result: AdminApiAnnouncementResult): void {
  view.value = result.announcements;
  notice.value = result.message;
}

// —— 表单：`editingId` 有值 = 在改这一条（否则是新建）
const editingId = ref("");
const draft = ref(emptyDraft());

function resetForm(): void {
  editingId.value = "";
  draft.value = emptyDraft();
}

function startEdit(item: AdminApiAnnouncementItem): void {
  editingId.value = item.id;
  draft.value = draftFromItem(item);
  const index = (view.value?.items ?? []).findIndex((row) => row.id === item.id);
  notice.value = `正在修改 #${index + 1}：改完点「保存修改」。`;
}

async function submit(): Promise<void> {
  const request = draftToRequest(draft.value);
  if (typeof request === "string") {
    notice.value = request;
    return;
  }
  const { cron, content } = request;
  await runWrite(async () => {
    applyResult(
      editingId.value.length > 0
        ? await adminApi.updateAnnouncement(editingId.value, { ...content, cron })
        : await adminApi.createAnnouncement(groupFilter.value, cron, content),
    );
    resetForm();
  });
}

// —— 行内动作：删除与试发要二次确认
async function toggle(item: AdminApiAnnouncementItem): Promise<void> {
  await runWrite(async () => {
    applyResult(
      await adminApi.updateAnnouncement(item.id, { enabled: !item.enabled }),
    );
  });
}

const deleteTarget = ref<AdminApiAnnouncementItem | null>(null);
const sendTarget = ref<AdminApiAnnouncementItem | null>(null);
const detailTarget = ref<AdminApiAnnouncementItem | null>(null);

async function confirmRemove(): Promise<void> {
  const target = deleteTarget.value;
  if (!target) {
    return;
  }
  await runWrite(async () => {
    applyResult(await adminApi.removeAnnouncement(target.id));
    if (editingId.value === target.id) {
      resetForm();
    }
  });
  deleteTarget.value = null;
}

async function confirmSend(): Promise<void> {
  const target = sendTarget.value;
  if (!target) {
    return;
  }
  await runWrite(async () => {
    notice.value = (await adminApi.sendAnnouncement(target.id)).message;
  });
  sendTarget.value = null;
}
</script>

<template>
  <section class="card">
    <h1>定时发言</h1>
    <p class="hint">
      机器人按 cron 在本群定时发言（<b>默认关闭</b>：新建出来是停用状态，要显式「启用」）。
      时间表是标准 5 段 <code>分 时 日 月 周</code>（本地时区），支持 <code>*</code>、
      区间 <code>1-5</code>、步长 <code>0-59/10</code>、列表 <code>8,20</code>；
      表格里会给<b>后五次执行时间</b>，写错了一眼就能看出来。形态选「卡片」时可以用引用块与按钮，
      按钮点击后等于发送对应指令（与手输同一条权限路径）。同一任务同一分钟只发一次，
      重启不重发、错过的时间点也不补发；发送失败只私信配置者，群里不留痕迹。
    </p>

    <div class="toolbar">
      <span class="field">
        <label for="announcement-group">群</label>
        <GroupSelect
          id="announcement-group"
          v-model="groupFilter"
          :group-ids="manageableGroups"
          @change="switchGroup"
        />
      </span>
      <button type="button" class="link" :disabled="loading" @click="load">刷新</button>
      <span v-if="view" class="hint">共 {{ view.total }} 条</span>
    </div>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="view === null"
    />
    <p v-if="notice" id="announcement-notice" class="hint">{{ notice }}</p>
    <p v-if="view && !view.enabled" id="announcement-switch-off" class="warning">
      平台总开关（配置页「定时发言总开关」，或私信 <code>/config set
      scheduledAnnounceEnabled on</code>）现在是<b>关</b>的：下面这些任务都不会触发。
    </p>
    <p v-if="view" class="hint">
      每群每小时最多 {{ view.hourlyLimit === 0 ? "不限" : `${view.hourlyLimit} 条` }}
      （防手滑把 cron 写成 <code>* * * * *</code>）。
    </p>

    <template v-if="view">
      <p v-if="view.items.length === 0" class="placeholder">
        这个群还没有定时发言，用下面的表单新建一条。
      </p>
      <AnnouncementTable
        v-else
        :items="view.items"
        :busy="busy"
        @toggle="toggle"
        @edit="startEdit"
        @send="(item) => (sendTarget = item)"
        @remove="(item) => (deleteTarget = item)"
        @detail="(item) => (detailTarget = item)"
      />

      <AnnouncementForm
        v-model:draft="draft"
        :editing="editingId !== ''"
        :busy="busy"
        @submit="submit"
        @cancel="resetForm"
      />
    </template>

    <ModalDialog
      :open="deleteTarget !== null"
      title="确认删除这条定时发言？"
      confirm-text="确认删除"
      danger
      :busy="busy"
      @close="deleteTarget = null"
      @confirm="confirmRemove"
    >
      <p>
        删除后不能再恢复：<code>{{ deleteTarget?.cron }}</code>
        {{ deleteTarget?.text }}
      </p>
    </ModalDialog>

    <ModalDialog
      :open="sendTarget !== null"
      title="确认现在试发一条？"
      confirm-text="确认试发"
      :busy="busy"
      @close="sendTarget = null"
      @confirm="confirmSend"
    >
      <p>
        这会在<b>群里真实发出</b>一条（不是预览），并且同样计入每小时上限。
        <template v-if="sendTarget && !sendTarget.enabled">
          这条任务本身还是停用状态，试发不会把它打开。
        </template>
      </p>
    </ModalDialog>

    <AnnouncementDetailDialog :item="detailTarget" @close="detailTarget = null" />
  </section>
</template>
