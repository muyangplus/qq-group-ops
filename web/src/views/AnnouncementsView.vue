<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";
import { RouterLink } from "vue-router";

import {
  adminApi,
  type AdminApiAnnouncementItem,
  type AdminApiAnnouncementResult,
  type AdminApiAnnouncementsView,
} from "@/api/admin";
import GroupSelect from "@/components/GroupSelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useQuerySync } from "@/composables/useQuerySync";
import { useTask } from "@/composables/useTask";
import { errorText } from "@/lib/errors";
import { useScopeStore } from "@/stores/scope";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";
import AnnouncementForm from "@/views/announcements/AnnouncementForm.vue";
import AnnouncementList from "@/views/announcements/AnnouncementList.vue";
import {
  draftFromItem,
  draftToRequest,
  emptyDraft,
  type DraftImage,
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
const session = useSessionStore();
const { groupsAt } = useGroupScope();
const manageableGroups = computed(() => groupsAt(GROUP_ADMIN_LEVEL));
const groupFilter = ref(
  useScopeStore().initial(manageableGroups.value, manageableGroups.value[0] ?? ""),
);

const view = ref<AdminApiAnnouncementsView | null>(null);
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

async function load(): Promise<void> {
  if (groupFilter.value.length === 0) {
    view.value = null;
    error.value = "当前账号没有具备群管理员（130）权限的群，无法配置定时发言。";
    return;
  }
  await runLoad(async () => {
    view.value = await adminApi.announcements(groupFilter.value);
    error.value = "";
  });
}

useQuerySync({ group: groupFilter }, { reload: switchGroup, allowed: { group: manageableGroups.value } });
onMounted(load);

function switchGroup(): void {
  resetForm();
  notice.value = "";
  void load();
}

const { pending: busy, run: runWrite } = useTask((text) => {
  report(text, false);
});

/** 增 / 改 / 启停 / 删都会带回整份新列表：直接替换，不再拉一次。 */
function applyResult(result: AdminApiAnnouncementResult): void {
  view.value = result.announcements;
  report(result.message, true);
}

// —— 表单：`editingId` 有值 = 在改这一条（否则是新建）
const editingId = ref("");
const draft = ref(emptyDraft());
const form = useTemplateRef<InstanceType<typeof AnnouncementForm>>("form");

function resetForm(): void {
  editingId.value = "";
  draft.value = emptyDraft();
}

function startEdit(item: AdminApiAnnouncementItem): void {
  editingId.value = item.id;
  draft.value = draftFromItem(item);
  notice.value = "";
  form.value?.focus();
}

/** 图片在文字之后单独存；存不上时返回原因（文字已经保存了，不当成整次失败）。 */
async function saveImage(
  item: AdminApiAnnouncementItem,
  image: DraftImage,
): Promise<string | undefined> {
  try {
    if (image.data !== undefined) {
      view.value = (await adminApi.setAnnouncementImage(item.id, image.data)).announcements;
    } else if (image.url === "" && item.image) {
      view.value = (await adminApi.removeAnnouncementImage(item.id)).announcements;
    }
    return undefined;
  } catch (cause) {
    return `文字已保存，图片保存失败：${errorText(cause)}`;
  }
}

async function submit(): Promise<void> {
  const request = draftToRequest(draft.value);
  if (typeof request === "string") {
    report(request, false);
    return;
  }
  const { cron, content } = request;
  const { image } = draft.value;
  await runWrite(async () => {
    const saved =
      editingId.value.length > 0
        ? await adminApi.updateAnnouncement(editingId.value, { ...content, cron })
        : await adminApi.createAnnouncement(groupFilter.value, cron, content);
    applyResult(saved);
    const item = saved.announcement;
    if (item) {
      const problem = await saveImage(item, image);
      if (problem !== undefined) {
        // 留在「修改」状态：再点一次保存就行，不会重复新建
        editingId.value = item.id;
        report(problem, false);
        return;
      }
    }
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
    report((await adminApi.sendAnnouncement(target.id)).message, true);
  });
  sendTarget.value = null;
}
</script>

<template>
  <section>
    <PageHead title="定时发言" sub="机器人按时间表在群内发言。新建后默认停用，启用后才会发送。">
      <GroupSelect
        id="announcement-group"
        v-model="groupFilter"
        :group-ids="manageableGroups"
        @change="switchGroup"
      />
      <RefreshButton :busy="loading" @click="load" />
      <template #help>
        <p>
          按服务器所在时区计算。每天、每周、每月可直接选择；更复杂的时间请选「自定义」，填写 5 段 cron：<code>分 时 日 月 周</code>，支持
          <code>*</code>、区间 <code>1-5</code>、步长 <code>0-59/10</code>、列表
          <code>8,20</code>。列表会显示接下来五次的发送时间，便于核对。
        </p>
        <p>引用块和按钮仅在「卡片」形式下可用。点击按钮等同于发送对应指令，权限与手动输入一致。</p>
        <p>
          同一条发言在同一分钟内仅发送一次，重启后不重发，错过的不补发。发送失败时仅私信配置人，群内不显示。
        </p>
        <p v-if="view">
          每群每小时最多 {{ view.hourlyLimit === 0 ? "不限" : `${view.hourlyLimit} 条` }}。
        </p>
      </template>
    </PageHead>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="view === null"
    />
    <p
      v-if="notice"
      id="announcement-notice"
      :class="noticeOk ? 'ok' : 'error'"
      role="status"
    >
      {{ notice }}
    </p>
    <p v-if="view && !view.enabled" id="announcement-switch-off" class="warning">
      定时发言总开关当前为<b>关闭</b>状态，以下任务均不会触发。<RouterLink
        v-if="session.isSuperAdmin"
        :to="{ name: 'settings', hash: '#scheduledAnnounceEnabled' }"
        >前往开启</RouterLink
      ><template v-else>请联系全局超管在「配置」页开启。</template>
    </p>

    <template v-if="view">
      <p v-if="view.items.length === 0" class="panel placeholder">
        该群暂无定时发言，可在下方新建。
      </p>
      <AnnouncementList
        v-else
        :items="view.items"
        :busy="busy"
        @toggle="toggle"
        @edit="startEdit"
        @send="(item) => (sendTarget = item)"
        @remove="(item) => (deleteTarget = item)"
      />

      <AnnouncementForm
        ref="form"
        v-model:draft="draft"
        :editing="editingId !== ''"
        :busy="busy"
        :mention-allowed="view.mentionEveryoneEnabled"
        @submit="submit"
        @cancel="resetForm"
      />
    </template>

    <ModalDialog
      :open="deleteTarget !== null"
      title="删除该定时发言？"
      confirm-text="确认删除"
      danger
      :busy="busy"
      @close="deleteTarget = null"
      @confirm="confirmRemove"
    >
      <p>
        <code>{{ deleteTarget?.cron }}</code> {{ deleteTarget?.text }}
      </p>
      <p>删除后无法恢复。如仅需暂停发送，请点击「停用」。</p>
    </ModalDialog>

    <ModalDialog
      :open="sendTarget !== null"
      title="立即发送到群？"
      confirm-text="确认试发"
      :busy="busy"
      @close="sendTarget = null"
      @confirm="confirmSend"
    >
      <p>
        会<b>实际发送到群</b>，并非预览，且计入每小时上限。
        <template v-if="sendTarget && !sendTarget.enabled">
          该发言当前为停用状态，试发不会将其启用。
        </template>
        <template v-if="sendTarget?.mentionAll">试发不会 @全体成员，仅按时间表发送时才会。</template>
      </p>
    </ModalDialog>
  </section>
</template>
