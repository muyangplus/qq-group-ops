<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiActivityAction,
  type AdminApiActivityItem,
  type AdminApiActivitySettingField,
  type AdminApiActivityStatusOptions,
} from "@/api/admin";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { useQuerySync } from "@/composables/useQuerySync";
import { useTask } from "@/composables/useTask";
import { entityLabel } from "@/lib/entity";
import { errorText } from "@/lib/errors";
import { useScopeStore } from "@/stores/scope";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";
import ActivityRow from "@/views/activities/ActivityRow.vue";
import CopyDialog from "@/views/activities/CopyDialog.vue";
import ShareDialog from "@/views/activities/ShareDialog.vue";
import { fieldInputToText } from "@/views/activities/fieldInput";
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

const STATUS_OPTIONS = [
  { value: "", label: "全部" },
  { value: "draft", label: "草稿" },
  { value: "open", label: "报名中" },
  { value: "closed", label: "已结束" },
  { value: "cancelled", label: "已取消" },
];
const groupFilter = ref(useScopeStore().initial(groupIds.value, ""));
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

useQuerySync(
  { group: groupFilter, status: statusFilter, page },
  { reload: load, allowed: { group: groupIds.value } },
);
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
async function saveField(item: AdminApiActivityItem, clear = false): Promise<void> {
  const draft = drafts.value[item.code] ?? emptyRowDraft();
  const field = draft.field;
  const value = clear ? "clear" : fieldInputToText(String(draft.value));
  if (field.length === 0) {
    fail("先选要改的字段。");
    return;
  }
  if (value.length === 0) {
    fail("填上新的内容；要清空就点「清空」。");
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
  options?: AdminApiActivityStatusOptions,
): Promise<void> {
  await runOnRow(item, async () => {
    const result = await adminApi.setActivityStatus(item.code, action, options);
    cancelTarget.value = null;
    openTarget.value = null;
    return `${result.message}（${item.title}）`;
  });
}

/** 取消会影响已报名的人、开放会往群里发消息，都先确认；结束随时能改回来，直接做。 */
const cancelTarget = ref<AdminApiActivityItem | null>(null);
const openTarget = ref<AdminApiActivityItem | null>(null);
/** 开放报名时要不要把卡片发到发布群；每次打开确认框都从「发」开始。 */
const sendCards = ref(true);
/** 取消活动时要不要私信报名的人；每次打开确认框都从「通知」开始。 */
const notifyCancel = ref(true);
/** 取消时会通知到的人数：已报名 + 候补。 */
const cancelAudience = computed(
  () => (cancelTarget.value?.registered ?? 0) + (cancelTarget.value?.waitlisted ?? 0),
);

function changeStatus(item: AdminApiActivityItem, action: AdminApiActivityAction): void {
  if (action === "cancel") {
    notifyCancel.value = true;
    cancelTarget.value = item;
    return;
  }
  if (action === "open") {
    sendCards.value = true;
    openTarget.value = item;
    return;
  }
  void setStatus(item, action);
}

async function confirmOpen(): Promise<void> {
  const item = openTarget.value;
  if (item !== null) {
    await setStatus(item, "open", { sendCards: sendCards.value });
  }
}

async function confirmCancel(): Promise<void> {
  const item = cancelTarget.value;
  if (item !== null) {
    await setStatus(item, "cancel", {
      notify: notifyCancel.value && cancelAudience.value > 0,
    });
  }
}

const copyTarget = ref<AdminApiActivityItem | null>(null);
const shareTarget = ref<AdminApiActivityItem | null>(null);

async function copyActivity(title: string): Promise<void> {
  const item = copyTarget.value;
  if (item !== null) {
    await runOnRow(item, async () => {
      const result = await adminApi.copyActivity(item.code, title);
      copyTarget.value = null;
      return result.message;
    });
  }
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
/** 只管一个群的人不用选；看着某个群时默认就建在这个群。 */
const newGroup = ref(
  manageGroups.value.length === 1
    ? manageGroups.value[0]!
    : manageGroups.value.includes(groupFilter.value)
      ? groupFilter.value
      : "",
);
const newTitle = ref("");
/** 建活动时最常要填的几项，不填就空着；其余的在活动卡片里改。 */
const NEW_FIELDS = [
  { field: "startAt", label: "开始时间", type: "datetime-local" },
  { field: "closeAt", label: "报名截止", type: "datetime-local" },
  { field: "capacity", label: "名额", type: "number" },
] as const;
const newValues = ref<Record<string, string | number>>({});
/** 刚建好的那个：卡片直接展开，接着填简介这些。 */
const createdCode = ref("");
const { pending: creating, run: runCreate } = useTask(fail);

async function createActivity(): Promise<void> {
  const group = newGroup.value;
  const title = newTitle.value.trim();
  if (group.length === 0 || title.length === 0) {
    fail("请选择归属群并填写标题。");
    return;
  }
  await runCreate(async () => {
    const { activity, message } = await adminApi.createActivity(group, title);
    // 活动已经建好：某一项没存上只说明是哪项，不当成整次失败，免得再点一次建出两个
    const failures: string[] = [];
    for (const { field, label } of NEW_FIELDS) {
      const value = fieldInputToText(String(newValues.value[field] ?? ""));
      if (value !== "") {
        try {
          await adminApi.updateActivityField(activity.code, field, value);
        } catch (cause) {
          failures.push(`${label}没存上：${errorText(cause)}`);
        }
      }
    }
    notice.value = message;
    newTitle.value = "";
    newValues.value = {};
    createdCode.value = activity.code;
    // 正筛着别的状态或别的群时，新建的草稿会看不见
    if (statusFilter.value !== "draft") {
      statusFilter.value = "";
    }
    if (groupFilter.value !== "" && groupFilter.value !== group) {
      groupFilter.value = group;
    }
    await search();
    await nextTick();
    document.getElementById(`activity-${activity.code}`)?.scrollIntoView?.({ block: "center" });
    if (failures.length > 0) {
      fail(`${failures.join("；")}。可以在活动卡片里再填。`);
    }
  });
}
</script>

<template>
  <section>
    <PageHead title="活动" sub="建活动、开关报名、导出名单。新建的是草稿，开放报名时可以把卡片发到群里。">
      <GroupSelect
        id="activity-group"
        v-model="groupFilter"
        :group-ids="groupIds"
        empty-label="全部群"
        @change="search"
      />
      <RefreshButton :busy="loading" @click="load" />
      <template #help>
        <p>查看需要本群审核员（120），新建和修改需要本群群管理员（130）。</p>
        <p>
          改活动内容和在机器人里发 <code>/activity set &lt;短码&gt; &lt;字段&gt; &lt;值&gt;</code>
          效果一样。改完会私信已报名和候补的人；
          名额改小到已满时，还会在群里发一次「活动已满」。
        </p>
        <p>
          填了「开始时间」和「开始前私信提醒」，到时会私信已报名的人；没和机器人私聊过、或关了主动消息的人收不到，
          发完会把结果私信给发起人。
        </p>
        <p>
          「报名附加问题」最多 5 道，报名人在私信里逐题回答，答案只出现在完整名单里。
          不要收身份证号、银行卡号这类信息。
        </p>
        <p>名单默认不含学号、班级、学院和附加问题的答案；完整名单含这些信息，两种导出都会记入审计。</p>
      </template>
    </PageHead>

    <PageFeedback :error="error" :notice="notice" />

    <!-- 新建活动：只建草稿（不广播），服务端自动绑定创建群 -->
    <section class="panel pad">
      <h2 class="panel-title">新建活动</h2>
      <div class="filters create">
        <span class="field">
          <label for="activity-new-group">归属群</label>
          <GroupSelect
            id="activity-new-group"
            v-model="newGroup"
            aria-label="归属群"
            :remember="false"
            :disabled="manageGroups.length === 0"
            :group-ids="manageGroups"
            empty-label="选择群"
          />
        </span>
        <span class="field grow">
          <label for="activity-new-title">标题</label>
          <input
            id="activity-new-title"
            v-model="newTitle"
            maxlength="60"
            placeholder="例如：周三晚自习"
            @keyup.enter="createActivity"
          />
        </span>
        <span v-for="item in NEW_FIELDS" :key="item.field" class="field">
          <label :for="`activity-new-${item.field}`">{{ item.label }}（可不填）</label>
          <input
            :id="`activity-new-${item.field}`"
            v-model="newValues[item.field]"
            :type="item.type"
            min="1"
          />
        </span>
        <button
          type="button"
          :disabled="creating || !newGroup || newTitle.trim().length === 0"
          @click="createActivity"
        >
          新建活动
        </button>
      </div>
      <p v-if="manageGroups.length === 0" class="muted-text">
        新建活动需要群管理员（130），你名下没有这样的群。
      </p>
    </section>

    <div class="filters list-filters">
      <SegmentTabs
        v-model="statusFilter"
        label="状态"
        :options="STATUS_OPTIONS"
        @change="search"
      />
      <span class="total">共 {{ total }} 个</span>
    </div>

    <div v-if="items.length === 0" class="panel">
      <PageFeedback
        :loading="loading"
        empty
        :empty-text="error ? '活动没有加载出来。' : '没有符合条件的活动。'"
      />
    </div>
    <ul v-else class="activities">
      <li v-for="item in items" :id="`activity-${item.code}`" :key="item.activityId" class="panel">
        <ActivityRow
          v-model:draft="drafts[item.code]!"
          :item="item"
          :expanded="item.code === createdCode"
          :can-manage="canManage(item.groupId)"
          :busy="busyCode === item.code"
          :setting-fields="settingFields"
          :bindable-groups="bindableGroups(item)"
          @status="(action) => changeStatus(item, action)"
          @save-field="(clear) => saveField(item, clear)"
          @copy="copyTarget = item"
          @share="shareTarget = item"
          @bind="bindGroup(item)"
          @unbind="(groupId) => unbindGroup(item, groupId)"
        />
      </li>
    </ul>

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />

    <CopyDialog
      :item="copyTarget"
      :busy="copyTarget !== null && busyCode === copyTarget.code"
      :error="error"
      @close="copyTarget = null"
      @confirm="copyActivity"
    />
    <ShareDialog :item="shareTarget" @close="shareTarget = null" />

    <ModalDialog
      :open="openTarget !== null"
      title="开放报名？"
      :busy="openTarget !== null && busyCode === openTarget.code"
      :error="error"
      :confirm-text="sendCards ? '开放并发卡片' : '只开放报名'"
      @close="openTarget = null"
      @confirm="confirmOpen"
    >
      <template v-if="openTarget">
        <p>「{{ openTarget.title }}」开放后，成员就可以报名。</p>
        <label class="choice">
          <input v-model="sendCards" type="radio" name="activity-open-cards" :value="true" />
          <span>
            <strong>开放，并把活动卡片发到 {{ openTarget.boundGroups.length }} 个群</strong>
            <span class="choice-note">
              {{ openTarget.boundGroups.map((group) => entityLabel(group, group.officialId)).join("、") }}
            </span>
            <span class="choice-note">
              订阅了这些群活动通知的人还会收到私信。<template v-if="openTarget.mentionAll"
                >这个活动设了提醒全体：@全体的总开关开着时，还会在这些群里 @全体成员，每群每天最多 1 次。</template
              >
            </span>
          </span>
        </label>
        <label class="choice">
          <input v-model="sendCards" type="radio" name="activity-open-cards" :value="false" />
          <span>
            <strong>只开放，不发卡片</strong>
            <span class="choice-note">群里和私信都不会收到消息。</span>
          </span>
        </label>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="cancelTarget !== null"
      title="取消这个活动？"
      danger
      :busy="cancelTarget !== null && busyCode === cancelTarget.code"
      :error="error"
      :confirm-text="
        cancelAudience === 0 ? '确认取消活动' : notifyCancel ? '取消活动并通知' : '只取消活动'
      "
      @close="cancelTarget = null"
      @confirm="confirmCancel"
    >
      <template v-if="cancelTarget">
        <p>
          「{{ cancelTarget.title }}」现在有 {{ cancelTarget.registered }} 人报名<template
            v-if="cancelTarget.waitlisted"
            >、{{ cancelTarget.waitlisted }} 人候补</template
          >，取消后不能再报名。
        </p>
        <template v-if="cancelAudience > 0">
          <label class="choice">
            <input v-model="notifyCancel" type="radio" name="activity-cancel-notify" :value="true" />
            <span>
              <strong>取消，并私信通知 {{ cancelAudience }} 人</strong>
              <span class="choice-note">
                给已报名和候补的人发「活动已取消」。同一个活动每人只通知一次。
              </span>
            </span>
          </label>
          <label class="choice">
            <input v-model="notifyCancel" type="radio" name="activity-cancel-notify" :value="false" />
            <span>
              <strong>只取消，不通知</strong>
              <span class="choice-note">报名的人不会收到消息。</span>
            </span>
          </label>
        </template>
      </template>
    </ModalDialog>
  </section>
</template>

<style scoped>
.choice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  cursor: pointer;
}

.choice > span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.choice-note {
  display: block;
  margin-top: 2px;
}

.create {
  margin: 10px 0 0;
}

.grow {
  flex: 1 1 220px;
}

/* 日期时间控件自带最小宽度，手机上两个排不进一行 */
@media (max-width: 640px) {
  .create .field {
    flex: 1 1 100%;
  }

  .create .field input {
    width: 100%;
    min-width: 0;
  }
}

.list-filters {
  margin-top: 20px;
}

.activities {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
  align-items: start;
  gap: 18px;
}

.activities > li {
  min-width: 0;
  margin: 0;
  padding: 20px 24px;
}

/* 黑白外观：一行一个，排成一张表的样子 */
:root[data-look="mono"] .activities {
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

:root[data-look="mono"] .activities > li {
  padding: 14px 20px;
  border: 0;
  border-radius: 0;
  background: none;
}

:root[data-look="mono"] .activities > li + li {
  border-top: 1px solid var(--line);
}

@media (max-width: 860px) {
  .activities > li {
    padding: 16px;
  }
}
</style>
