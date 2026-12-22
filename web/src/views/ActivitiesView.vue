<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiActivityAction,
  type AdminApiActivityItem,
  type AdminApiActivitySettingField,
} from "@/api/admin";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { useTask } from "@/composables/useTask";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";
import ActivityRow from "@/views/activities/ActivityRow.vue";
import { emptyRowDraft, type ActivityRowDraft } from "@/views/activities/rowDraft";

/**
 * 活动列表与开关（E2-c）。
 *
 * 口径（docs/ADMIN-API.md）：列表按「本群审核员 120 起」裁剪；
 * `open / close / cancel` 要本群**群管理员 130**；名单 CSV 走
 * `GET /api/activities/:code/export.csv`（默认脱敏，`?full=1` 带隐私列，两种都写审计）。
 */
const session = useSessionStore();
const { groupIds, groupsAt } = useGroupScope();
/** 只有本群群管理员（130）才能新建活动 / 改发布群，下拉里只列这些群。 */
const manageGroups = computed(() => groupsAt(GROUP_ADMIN_LEVEL));

const groupFilter = ref("");
const statusFilter = ref("");
/** 每行还没提交的输入；key 是活动短码。 */
const drafts = ref<Record<string, ActivityRowDraft>>({});

const { items, total, page, totalPages, loading, error, load, search, goto } =
  usePagedList<AdminApiActivityItem>({
    pageSize: 20,
    fetch: async (paging) => {
      const result = await adminApi.activities({
        ...paging,
        group: groupFilter.value,
        status: statusFilter.value,
      });
      for (const item of result.items) {
        drafts.value[item.code] ??= emptyRowDraft();
      }
      return result;
    },
  });

const notice = ref("");
const settingFields = ref<AdminApiActivitySettingField[]>([]);

/** 字段目录只影响「改字段」那块：拿不到就整块不显示，不影响列表与开关。 */
async function loadSettingFields(): Promise<void> {
  try {
    settingFields.value = await adminApi.activitySettingFields();
  } catch {
    settingFields.value = [];
  }
}

onMounted(() => {
  void load();
  void loadSettingFields();
});

function canManage(groupId: string): boolean {
  return session.levelIn(groupId) >= GROUP_ADMIN_LEVEL;
}

function fail(text: string): void {
  error.value = text;
}

// —— 行内动作：同一时间只让被操作的那一行禁用
const busyCode = ref("");
const rowTask = useTask(fail);

/** 跑一个行内动作：成功后显示回执并刷新列表。 */
async function runOnRow(
  item: AdminApiActivityItem,
  work: () => Promise<string>,
): Promise<void> {
  busyCode.value = item.code;
  await rowTask.run(async () => {
    notice.value = await work();
    await load();
  });
  busyCode.value = "";
}

/** 改一个活动字段：与 `/activity set` 同一套写法（清空写 `clear`）。 */
async function saveField(item: AdminApiActivityItem): Promise<void> {
  const draft = drafts.value[item.code] ?? emptyRowDraft();
  const field = draft.field;
  const value = draft.value.trim();
  if (field.length === 0) {
    fail("先选要改的字段。");
    return;
  }
  if (value.length === 0) {
    fail("填上新值（清空写 clear）。");
    return;
  }
  await runOnRow(item, async () => {
    const result = await adminApi.updateActivityField(item.code, field, value);
    draft.value = "";
    return `${item.title}：${result.fieldLabel} ${result.before} → ${result.after}`;
  });
}

async function setStatus(
  item: AdminApiActivityItem,
  action: AdminApiActivityAction,
): Promise<void> {
  await runOnRow(item, async () => {
    const result = await adminApi.setActivityStatus(item.code, action);
    return `${result.message}（${item.title}）`;
  });
}

/** 该行还能绑哪些群：只列自己管得动、且当前没绑过的群。 */
function bindableGroups(item: AdminApiActivityItem): string[] {
  const bound = new Set(item.boundGroups.map((group) => group.officialId));
  return manageGroups.value.filter((groupId) => !bound.has(groupId));
}

async function bindGroup(item: AdminApiActivityItem): Promise<void> {
  const draft = drafts.value[item.code] ?? emptyRowDraft();
  const group = draft.bindTarget;
  if (group.length === 0) {
    fail("先选一个要绑定的群。");
    return;
  }
  await runOnRow(item, async () => {
    const result = await adminApi.bindActivityGroup(item.code, group);
    draft.bindTarget = "";
    return `${result.message}（${item.title}）`;
  });
}

async function unbindGroup(item: AdminApiActivityItem, group: string): Promise<void> {
  await runOnRow(item, async () => {
    const result = await adminApi.unbindActivityGroup(item.code, group);
    return `${result.message}（${item.title}）`;
  });
}

// —— 新建活动 = 只建**草稿**（不广播），服务端会自动绑定创建群
const newGroup = ref("");
const newTitle = ref("");
const { pending: creating, run: runCreate } = useTask(fail);

async function createActivity(): Promise<void> {
  const group = newGroup.value;
  const title = newTitle.value.trim();
  if (group.length === 0 || title.length === 0) {
    fail("请选择归属群并填写标题。");
    return;
  }
  await runCreate(async () => {
    const result = await adminApi.createActivity(group, title);
    notice.value = result.message;
    newTitle.value = "";
    await load();
  });
}
</script>

<template>
  <section class="card">
    <h1>活动</h1>

    <div class="toolbar">
      <span class="field">
        <label for="activity-group">群</label>
        <GroupSelect
          id="activity-group"
          v-model="groupFilter"
          :group-ids="groupIds"
          empty-label="（我够权限的全部群）"
          @change="search"
        />
      </span>
      <span class="field">
        <label for="activity-status">状态</label>
        <select id="activity-status" v-model="statusFilter" @change="search">
          <option value="">（全部）</option>
          <option value="draft">草稿</option>
          <option value="open">报名中</option>
          <option value="closed">已结束</option>
          <option value="cancelled">已取消</option>
        </select>
      </span>
      <button type="button" class="link" :disabled="loading" @click="load">
        刷新
      </button>
      <span class="hint">共 {{ total }} 条</span>
    </div>

    <PageFeedback
      :error="error"
      :notice="notice"
    />

    <!-- 新建活动：只建草稿（不广播），服务端自动绑定创建群 -->
    <h2 class="section-title">新建活动（草稿）</h2>
    <div class="toolbar">
      <span class="field">
        <label for="activity-new-group">归属群</label>
        <GroupSelect
          id="activity-new-group"
          v-model="newGroup"
          :disabled="manageGroups.length === 0"
          :group-ids="manageGroups"
          empty-label="（选择归属群）"
        />
      </span>
      <span class="field">
        <label for="activity-new-title">标题</label>
        <input
          id="activity-new-title"
          v-model="newTitle"
          maxlength="60"
          placeholder="例如：周三晚自习"
        />
      </span>
      <button
        type="button"
        :disabled="creating || !newGroup || newTitle.trim().length === 0"
        @click="createActivity"
      >
        新建活动
      </button>
      <span class="hint">
        新建后是「草稿」，不会往群里发卡；开放报名才会广播。需要本群群管理员（130）。
      </span>
    </div>

    <p class="hint">
      每行的「改字段」与机器人里的 <code>/activity set &lt;短码&gt; &lt;字段&gt; &lt;值&gt;</code>
      同一套写法（支持中文别名；清空写 <code>clear</code>）：改完会私信已报名 / 候补者，
      名额调小到已满还会在发布群广播一次「活动已满」。
    </p>

    <PageFeedback
      :loading="loading"
      :empty="items.length === 0 && !error"
      empty-text="没有活动。"
    />

    <ul class="list">
      <li v-for="item in items" :key="item.activityId">
        <ActivityRow
          v-model:draft="drafts[item.code]!"
          :item="item"
          :can-manage="canManage(item.groupId)"
          :busy="busyCode === item.code"
          :setting-fields="settingFields"
          :bindable-groups="bindableGroups(item)"
          @status="(action) => setStatus(item, action)"
          @save-field="saveField(item)"
          @bind="bindGroup(item)"
          @unbind="(groupId) => unbindGroup(item, groupId)"
        />
      </li>
    </ul>

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />
  </section>
</template>
