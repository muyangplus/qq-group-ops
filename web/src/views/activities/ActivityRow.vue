<script setup lang="ts">
import { computed, ref, watch } from "vue";

import type {
  AdminApiActivityAction,
  AdminApiActivityItem,
  AdminApiActivitySettingField,
} from "@/api/admin";
import AppIcon from "@/components/AppIcon.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import PopMenu from "@/components/PopMenu.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { entityLabel } from "@/lib/entity";
import { durationText } from "@/lib/duration";
import { formatWhen } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import QuestionChips from "@/views/activities/QuestionChips.vue";
import QuestionEditor from "@/views/activities/QuestionEditor.vue";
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
  /** 刚建好的：直接展开「修改内容」。 */
  expanded?: boolean;
}>();

/** 这一行还没提交的输入；存在页面里，翻页再回来不丢。 */
const draft = defineModel<ActivityRowDraft>("draft", { required: true });

const emit = defineEmits<{
  status: [action: AdminApiActivityAction];
  /** `clear` = 清空这一项。 */
  saveField: [clear?: boolean];
  copy: [];
  share: [];
  bind: [];
  unbind: [groupId: string];
}>();

const session = useSessionStore();

/** 当前选中的字段定义（用于提示文案）。 */
const selectedField = computed(() =>
  props.settingFields.find((field) => field.field === draft.value.field),
);

/** 开始前提醒的常用档位；其它时长用指令设。 */
const LEADS = ["30分钟", "1小时", "2小时", "1天"];

/** 清空要点两下：有人报名时会立刻通知他们。换一项就重新来。 */
const clearing = ref(false);
watch(
  () => draft.value.field,
  () => (clearing.value = false),
);
function clear(): void {
  if (clearing.value) {
    emit("saveField", true);
  }
  clearing.value = !clearing.value;
}

/** 能直接选的就不让人打字。 */
const CHOICES: Partial<
  Record<AdminApiActivitySettingField["kind"], ReadonlyArray<{ value: string; label: string }>>
> = {
  toggle: [
    { value: "开", label: "开" },
    { value: "关", label: "关" },
  ],
  mode: [
    { value: "manual", label: "有人退出时，由管理员释放名额" },
    { value: "auto", label: "有人退出时，自动递补下一位" },
  ],
};
const INPUT_TYPES: Partial<Record<AdminApiActivitySettingField["kind"], string>> = {
  datetime: "datetime-local",
  number: "number",
};
/** 字段说明是给指令写的，后半句教人写 `clear`；这里有「清空」按钮，去掉它。 */
const hint = computed(() => selectedField.value?.hint.replace(/[；。]\s*clear = .*$/u, "") ?? "");

/** 名额进度条的宽度。 */
const fill = computed(
  () => `${Math.min(100, (props.item.registered / (props.item.capacity || 1)) * 100)}%`,
);

/** 名单导出是**下载**：同源链接直接带会话 cookie，`?full=1` 才含学号 / 班级 / 学院。 */
function exportUrl(code: string, full: boolean): string {
  return `/api/activities/${encodeURIComponent(code)}/export.csv${full ? "?full=1" : ""}`;
}
</script>

<template>
  <article class="activity">
    <div class="activity-main">
      <p class="activity-title">
        <strong>{{ item.title }}</strong>
        <StatusBadge kind="activity" :value="item.status" />
        <code>{{ item.code }}</code>
      </p>
      <p class="hint">
        <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
        群 <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" />，创建于
        {{ formatWhen(item.createdAt) }}
      </p>
    </div>
    <div class="activity-count">
      <p>
        <strong>{{ item.registered }}</strong><template v-if="item.capacity"> / {{ item.capacity }}</template>
        人报名
      </p>
      <div v-if="item.capacity" class="meter my-1.5"><span :style="{ width: fill }" /></div>
      <p v-if="item.startAt" class="muted-text">
        {{ formatWhen(item.startAt) }} 开始<template v-if="item.remindBeforeMinutes"
          >，提前 {{ durationText(item.remindBeforeMinutes * 60) }}私信已报名成员</template
        >
      </p>
      <p class="muted-text">
        {{ item.closeAt ? `${formatWhen(item.closeAt)} 截止` : "未设置截止时间" }}
      </p>
      <p v-if="item.questions" class="muted-text">报名时需填写：<QuestionChips :questions="item.questions" /></p>
    </div>
    <div class="actions">
      <button
        v-if="item.status !== 'open'"
        type="button"
        :class="{ link: item.status !== 'draft' }"
        :disabled="!canManage || busy"
        :title="canManage ? '先确认是否将卡片发送到群' : '需要本群群管理员（130）'"
        @click="emit('status', 'open')"
      >
        {{ item.status === "draft" ? "开放报名" : "重新开放" }}
      </button>
      <button
        v-else
        type="button"
        class="link"
        :disabled="!canManage || busy"
        :title="canManage ? '' : '需要本群群管理员（130）'"
        @click="emit('status', 'close')"
      >
        结束报名
      </button>
      <PopMenu v-if="canManage">
        <button v-if="item.status !== 'cancelled'" type="button" @click="emit('share')">
          分享和二维码
        </button>
        <button type="button" :disabled="busy" @click="emit('copy')">复制活动</button>
        <a :href="exportUrl(item.code, false)" title="不含学号、班级、学院和附加问题的答案">导出名单</a>
        <a :href="exportUrl(item.code, true)" title="含学号、班级、学院和附加问题的答案，会记入审计">导出完整名单</a>
        <button
          v-if="item.status !== 'closed' && item.status !== 'open'"
          type="button"
          :disabled="busy"
          @click="emit('status', 'close')"
        >
          标为已结束
        </button>
        <button
          v-if="item.status !== 'cancelled'"
          type="button"
          class="danger"
          :disabled="busy"
          @click="emit('status', 'cancel')"
        >
          取消活动
        </button>
      </PopMenu>
    </div>

    <details class="activity-edit" :open="expanded">
      <summary>{{ canManage ? "修改内容与发布群" : "发布群" }}</summary>
      <div class="edit-grid">
        <!-- 改字段：字段表与写法完全复用指令层 `/activity set`（所以 `clear` 也能用） -->
        <template v-if="canManage && settingFields.length > 0">
          <span class="hint">修改内容</span>
          <div class="field-group">
            <select
              :id="`activity-field-${item.code}`"
              v-model="draft.field"
              aria-label="要修改的项"
              :disabled="busy"
              @change="draft.value = ''"
            >
              <option value="">选择要修改的项</option>
              <option
                v-for="field in settingFields"
                :key="field.field"
                :value="field.field"
              >
                {{ field.label }}
              </option>
            </select>
            <QuestionEditor
              v-if="selectedField?.kind === 'questions'"
              v-model="draft.value"
              :current="item.questions ?? ''"
              :disabled="busy"
            />
            <select
              v-else-if="selectedField?.kind === 'lead'"
              :id="`activity-value-${item.code}`"
              v-model="draft.value"
              aria-label="提前时间"
              :disabled="busy"
            >
              <option value="">提前时间</option>
              <option v-for="lead in LEADS" :key="lead" :value="lead">{{ lead }}</option>
              <option value="clear">不提醒</option>
            </select>
            <select
              v-else-if="selectedField && CHOICES[selectedField.kind]"
              :id="`activity-value-${item.code}`"
              v-model="draft.value"
              :aria-label="selectedField.label"
              :disabled="busy"
            >
              <option value="">请选择</option>
              <option
                v-for="choice in CHOICES[selectedField.kind]"
                :key="choice.value"
                :value="choice.value"
              >
                {{ choice.label }}
              </option>
            </select>
            <input
              v-else
              :id="`activity-value-${item.code}`"
              v-model="draft.value"
              :type="INPUT_TYPES[selectedField?.kind ?? 'text'] ?? 'text'"
              aria-label="新的内容"
              :disabled="busy || !draft.field"
              :placeholder="hint"
            />
            <button
              :id="`activity-field-save-${item.code}`"
              type="button"
              class="link"
              :disabled="busy || !draft.field"
              @click="emit('saveField')"
            >
              保存
            </button>
            <button
              v-if="selectedField?.clearable && !['lead', 'mode'].includes(selectedField.kind)"
              type="button"
              class="text"
              :disabled="busy"
              title="清除该项当前的内容"
              @click="clear"
            >
              {{ clearing ? "确认清空" : "清空" }}
            </button>
            <p v-if="selectedField?.kind === 'lead' && !item.startAt" class="muted-text">
              尚未设置开始时间，设置后才会提醒。
            </p>
            <p v-if="selectedField?.notifiesParticipants" class="muted-text">
              保存后会私信已报名和候补的成员。
            </p>
          </div>
        </template>

        <!-- 发布群：绑定集合为空时后端回落到归属群，至少一项 -->
        <span class="hint">发布群</span>
        <div class="field-group">
          <ul class="chips bound-groups">
            <li v-for="group in item.boundGroups" :key="group.officialId" class="chip">
              <EntityLabel :entity="group" :fallback="group.officialId" :details="false" />
              <button
                v-if="canManage && item.boundGroups.length > 1"
                type="button"
                :aria-label="`不再发送到群 ${entityLabel(group, group.officialId)}`"
                :disabled="busy"
                title="不再发送到该群"
                @click="emit('unbind', group.officialId)"
              >
                <AppIcon name="close" />
              </button>
            </li>
          </ul>
          <template v-if="canManage && bindableGroups.length > 0">
            <select v-model="draft.bindTarget" aria-label="添加发布群" :disabled="busy">
              <option value="">继续添加群</option>
              <option v-for="groupId in bindableGroups" :key="groupId" :value="groupId">
                {{ session.groupLabelIn(groupId) }}
              </option>
            </select>
            <button
              type="button"
              class="link"
              :disabled="busy || !draft.bindTarget"
              @click="emit('bind')"
            >
              添加
            </button>
          </template>
        </div>
      </div>
    </details>
  </article>
</template>

<style scoped>
.activity {
  display: grid;
  gap: 14px;
}

.activity-title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  font-size: 16px;
}

.activity-count {
  font-variant-numeric: tabular-nums;
}

.activity-count strong {
  font-size: 20px;
}

.activity > .actions > button {
  flex: 1;
}

.activity-edit summary {
  display: inline-block;
  color: var(--brand);
  font-weight: 600;
}

.edit-grid {
  display: grid;
  gap: 8px;
  margin-top: 10px;
  padding: 14px 16px;
  border-radius: var(--radius-control);
  background: var(--sunken);
}

.field-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.field-group input {
  flex: 1 1 160px;
  min-width: 0;
}

/* 黑白外观宽屏：标题、人数、按钮排成一行 */
@media (min-width: 861px) {
  :root[data-look="mono"] .activity {
    grid-template-columns: minmax(0, 1fr) 210px 150px;
    align-items: start;
    gap: 4px 20px;
  }

  :root[data-look="mono"] .activity-title,
  :root[data-look="mono"] .activity-count strong {
    font-size: 15px;
  }

  :root[data-look="mono"] .activity > .actions {
    justify-content: flex-end;
  }

  :root[data-look="mono"] .activity > .actions > button {
    flex: none;
  }

  :root[data-look="mono"] .activity-edit {
    grid-column: 1 / -1;
  }

  :root[data-look="mono"] .edit-grid {
    grid-template-columns: 70px minmax(0, 1fr);
    align-items: center;
  }

  :root[data-look="mono"] .field-group input {
    flex: 0 1 280px;
  }
}
</style>
