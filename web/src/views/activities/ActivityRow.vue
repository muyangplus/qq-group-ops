<script setup lang="ts">
import { computed } from "vue";

import type {
  AdminApiActivityAction,
  AdminApiActivityItem,
  AdminApiActivitySettingField,
} from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { formatDateTime } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import type { ActivityRowDraft } from "@/views/activities/rowDraft";

/**
 * 活动列表的一行：基本信息 + 发布群绑定 + 改字段 + 状态动作 + 名单导出。
 *
 * 这里只负责展示与收集输入，请求由页面发（`busy` 时整行按钮禁用）。
 */
const props = defineProps<{
  item: AdminApiActivityItem;
  /** 登录者在归属群够不够群管理员（130）。 */
  canManage: boolean;
  busy: boolean;
  /** 字段目录（与 `/activity set` 同一份）；空 = 拿不到，「改字段」整块不显示。 */
  settingFields: AdminApiActivitySettingField[];
  /** 还能绑哪些群：自己管得动、且当前没绑过的。 */
  bindableGroups: string[];
}>();

/** 这一行还没提交的输入；存在页面里，翻页再回来不丢。 */
const draft = defineModel<ActivityRowDraft>("draft", { required: true });

const emit = defineEmits<{
  status: [action: AdminApiActivityAction];
  saveField: [];
  bind: [];
  unbind: [groupId: string];
}>();

const session = useSessionStore();

/** 当前选中的字段定义（用于提示文案）。 */
const selectedField = computed(() =>
  props.settingFields.find((field) => field.field === draft.value.field),
);

/** 名单导出是**下载**：同源链接直接带会话 cookie，`?full=1` 才含学号 / 班级 / 学院。 */
function exportUrl(code: string, full: boolean): string {
  return `/api/activities/${encodeURIComponent(code)}/export.csv${full ? "?full=1" : ""}`;
}
</script>

<template>
  <div class="activity">
    <div class="row-main">
      <div class="row-title">
        <code>{{ item.code }}</code>
        <strong>{{ item.title }}</strong>
        <StatusBadge kind="activity" :value="item.status" />
      </div>
      <div class="hint">
        <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
        群 <EntityLabel :entity="item.group" :fallback="item.groupId" /> · 报名
        {{ item.registered }}<span v-if="item.capacity"> / {{ item.capacity }}</span>
        · 创建于 {{ formatDateTime(item.createdAt) }}
        <span v-if="item.closeAt"> · 截止 {{ formatDateTime(item.closeAt) }}</span>
      </div>
      <!-- 发布群：绑定集合为空时后端回落到归属群，至少一项 -->
      <ul class="chips bound-groups">
        <li class="hint">发布群</li>
        <li
          v-for="group in item.boundGroups"
          :key="group.officialId"
          class="chip-with-action"
        >
          <EntityLabel :entity="group" :fallback="group.officialId" />
          <button
            v-if="canManage && item.boundGroups.length > 1"
            type="button"
            class="chip"
            :disabled="busy"
            title="解绑这个发布群（至少要保留归属群作为发布目标）"
            @click="emit('unbind', group.officialId)"
          >
            解绑
          </button>
        </li>
      </ul>
    </div>
    <div class="row-actions">
      <button
        type="button"
        :disabled="!canManage || busy || item.status === 'open'"
        :title="canManage ? '开放报名' : '需要本群群管理员（130）'"
        @click="emit('status', 'open')"
      >
        开放
      </button>
      <button
        type="button"
        :disabled="!canManage || busy || item.status === 'closed'"
        :title="canManage ? '结束报名' : '需要本群群管理员（130）'"
        @click="emit('status', 'close')"
      >
        结束
      </button>
      <button
        type="button"
        class="danger"
        :disabled="!canManage || busy || item.status === 'cancelled'"
        :title="canManage ? '取消活动' : '需要本群群管理员（130）'"
        @click="emit('status', 'cancel')"
      >
        取消活动
      </button>
      <a
        class="button"
        :href="exportUrl(item.code, false)"
        :title="canManage ? '导出脱敏名单（不含学号 / 班级 / 学院）' : '需要本群群管理员（130）'"
        :class="{ disabled: !canManage }"
      >
        名单
      </a>
      <a
        class="button"
        :href="exportUrl(item.code, true)"
        title="导出完整名单（含学号 / 班级 / 学院，会写审计）"
        :class="{ disabled: !canManage }"
      >
        完整名单
      </a>
    </div>
    <div v-if="canManage" class="row-actions">
      <div class="field-group">
        <select
          v-model="draft.bindTarget"
          :disabled="busy || bindableGroups.length === 0"
          title="选择要绑定为发布 / 广播目标的群"
        >
          <option value="">绑定到…</option>
          <option v-for="groupId in bindableGroups" :key="groupId" :value="groupId">
            {{ session.groupLabelIn(groupId) }}
          </option>
        </select>
        <button
          type="button"
          :disabled="busy || !draft.bindTarget"
          title="把选中的群加为发布 / 广播目标"
          @click="emit('bind')"
        >
          绑定
        </button>
      </div>
      <!-- 改字段：字段表与写法完全复用指令层 `/activity set`（所以 `clear` 也能用） -->
      <div v-if="settingFields.length > 0" class="field-group">
        <select
          :id="`activity-field-${item.code}`"
          v-model="draft.field"
          :disabled="busy"
          title="选择要改的字段（与 /activity set 同一份字段表）"
        >
          <option value="">改字段…</option>
          <option
            v-for="field in settingFields"
            :key="field.field"
            :value="field.field"
          >
            {{ field.label }}
          </option>
        </select>
        <input
          :id="`activity-value-${item.code}`"
          v-model="draft.value"
          :disabled="busy"
          :placeholder="selectedField?.hint ?? '先选字段'"
          title="新值；写法与 /activity set 一致（清空写 clear）"
        />
        <button
          :id="`activity-field-save-${item.code}`"
          type="button"
          :disabled="busy || !draft.field"
          :title="
            selectedField?.notifiesParticipants
              ? '保存；改完会私信已报名 / 候补者'
              : '保存'
          "
          @click="emit('saveField')"
        >
          保存
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.activity {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}

.bound-groups {
  align-items: center;
}

.field-group {
  display: flex;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}

.field-group select {
  flex: none;
}

.field-group input {
  min-width: 0;
}
</style>
