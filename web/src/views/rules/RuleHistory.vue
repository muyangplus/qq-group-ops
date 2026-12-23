<script setup lang="ts">
import { computed, ref, watch } from "vue";

import {
  adminApi,
  type AdminApiRuleFieldState,
  type AdminApiRuleHistoryItem,
} from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PersonAvatar from "@/components/PersonAvatar.vue";
import { useTask } from "@/composables/useTask";
import { formatDateTime, formatWhen } from "@/lib/format";
import {
  describeRuleText,
  displayRuleValue,
  ruleField,
  ruleLabel,
  ruleValueToText,
} from "@/views/rules/ruleFields";
import { schedulesText } from "@/views/rules/ruleSchedule";
import type { RulesPage } from "@/views/rules/useRulesPage";

/** 改动记录：谁、什么时候、把哪几项从什么改成什么；能一键改回。 */
const props = defineProps<{ page: RulesPage }>();

const PAGE_SIZE = 10;

const items = ref<AdminApiRuleHistoryItem[] | null>(null);
const shown = ref(PAGE_SIZE);
const { pending: loading, run: runLoad } = useTask((text) => props.page.fail(text));

async function load(): Promise<void> {
  const group = props.page.groupId;
  if (group === "" || !props.page.canWrite) {
    items.value = null;
    return;
  }
  await runLoad(async () => {
    const view = await adminApi.ruleHistory(group);
    if (group === props.page.groupId) {
      items.value = view.items;
    }
  });
}

/** 换群重新来；规则重新拉取过（保存、恢复之后）也要跟着刷新。 */
watch(
  () => props.page.groupId,
  () => {
    items.value = null;
    shown.value = PAGE_SIZE;
  },
);
watch(() => props.page.view, load, { immediate: true });

const byId = computed(() => new Map((items.value ?? []).map((item) => [item.changeId, item])));

function stateText(field: string, state: AdminApiRuleFieldState): string {
  const def = ruleField(field);
  const value =
    field === "schedules"
      ? schedulesText(state.value)
      : def
        ? describeRuleText(def, ruleValueToText(def, state.value))
        : displayRuleValue(state.value);
  if (state.own) {
    return value;
  }
  return `${props.page.isGlobal ? "内置默认" : "跟随全局"}（${value}）`;
}

/** 名单类改动只列加了什么、删了什么：整份列出来看不出差别。 */
function listDiff(
  before: AdminApiRuleFieldState,
  after: AdminApiRuleFieldState,
): { added: string[]; removed: string[] } | null {
  if (
    ![before.value, after.value].every(
      (value) => Array.isArray(value) && value.every((item) => typeof item === "string"),
    )
  ) {
    return null;
  }
  const [was, became] = [before.value as string[], after.value as string[]];
  return {
    added: became.filter((item) => !was.includes(item)),
    removed: was.filter((item) => !became.includes(item)),
  };
}

function diffText(
  field: string,
  before: AdminApiRuleFieldState,
  after: AdminApiRuleFieldState,
): string {
  const diff = field === "escalationSteps" ? null : listDiff(before, after);
  if (!diff || (diff.added.length === 0 && diff.removed.length === 0)) {
    return `${stateText(field, before)} → ${stateText(field, after)}`;
  }
  return [
    diff.added.length > 0 ? `加了 ${diff.added.join("、")}` : "",
    diff.removed.length > 0 ? `删了 ${diff.removed.join("、")}` : "",
    after.own ? "" : props.page.isGlobal ? "改回内置默认" : "改为跟随全局",
  ]
    .filter((part) => part !== "")
    .join("；");
}

function blockedReason(item: AdminApiRuleHistoryItem): string {
  if (item.revert.targets.length > 0) {
    return "";
  }
  return item.revert.conflicts.length > 0
    ? "后来又改过，先改回后面的"
    : "现在已经和改动前一样";
}

// —— 改回
const target = ref<AdminApiRuleHistoryItem | null>(null);
const { pending: busy, run } = useTask((text) => props.page.fail(text));

const preview = computed(() => {
  const now = props.page.fieldState;
  return (target.value?.revert.targets ?? []).map(({ field, to }) => ({
    field,
    text: diffText(field, now(field), to),
  }));
});

async function confirmRevert(): Promise<void> {
  const item = target.value;
  if (item === null) {
    return;
  }
  await run(async () => {
    const result = await adminApi.revertRuleChange(props.page.groupId, item.changeId);
    target.value = null;
    await props.page.saved(result.message);
  });
}
</script>

<template>
  <section v-if="page.view" class="panel pad">
    <h2 class="panel-title">改动记录</h2>
    <p class="hint">
      机器人指令、卡片和后台改的都在这里，每个群留最近 100 次。更新到这个版本之前的改动没有记录。
    </p>
    <p v-if="!page.canWrite" class="placeholder">{{ page.writeDisabledReason }}，记录也要这个权限才能看。</p>
    <p v-else-if="items === null" class="placeholder">{{ loading ? "加载中…" : "没有读到记录。" }}</p>
    <p v-else-if="items.length === 0" class="placeholder">还没有改动。</p>
    <ol v-else id="rule-history" class="history">
      <li v-for="item in items.slice(0, shown)" :key="item.changeId">
        <PersonAvatar :id="item.actorId" :entity="item.actor" class="history-avatar" />
        <div class="history-main">
          <p>
            <b v-if="item.actorId">
              <EntityLabel :entity="item.actor" :fallback="item.actorId" :details="false" />
            </b>
            <b v-else>未知的人</b>
            {{ item.revertOf ? "改回了" : "改了" }} {{ item.fields.length }} 项
            <time class="muted-text" :title="formatDateTime(item.at)">{{ formatWhen(item.at) }}</time>
          </p>
          <p v-if="item.revertOf" class="hint">
            改回的是
            {{ byId.has(item.revertOf) ? formatWhen(byId.get(item.revertOf)?.at) : "一条更早" }}
            的改动
          </p>
          <ul>
            <li v-for="change in item.fields" :key="change.field">
              {{ ruleLabel(change.field) }}：{{ diffText(change.field, change.before, change.after) }}
            </li>
          </ul>
        </div>
        <div class="history-action">
          <button
            v-if="item.revert.targets.length > 0"
            type="button"
            class="link"
            :disabled="busy"
            @click="target = item"
          >
            改回
          </button>
          <span v-else class="hint">{{ blockedReason(item) }}</span>
        </div>
      </li>
    </ol>
    <button
      v-if="items && items.length > shown"
      type="button"
      class="link mt-3"
      @click="shown += PAGE_SIZE"
    >
      再看 {{ Math.min(PAGE_SIZE, items.length - shown) }} 条
    </button>
  </section>

  <ModalDialog
    :open="target !== null"
    title="改回这次改动？"
    :busy="busy"
    :error="page.error"
    confirm-text="确认改回"
    @close="target = null"
    @confirm="confirmRevert"
  >
    <p>
      {{ page.groupName }}<template v-if="page.isGlobal">：所有没有单独设置的群会一起变</template>
    </p>
    <dl id="rule-revert-diff" class="diff">
      <template v-for="item in preview" :key="item.field">
        <dt>{{ ruleLabel(item.field) }}</dt>
        <dd>{{ item.text }}</dd>
      </template>
    </dl>
    <p v-if="target && target.revert.conflicts.length > 0" class="warning">
      {{ target.revert.conflicts.map(ruleLabel).join("、") }}后来又改过，这次不动。
    </p>
    <p class="muted-text">改回也会记一条，之后还能再改回来。</p>
  </ModalDialog>
</template>

<style scoped>
.history {
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}

.history > li {
  display: flex;
  align-items: flex-start;
  gap: 8px 14px;
  padding: 12px 0;
  border-top: 1px solid var(--line);
}

.history-avatar {
  width: 34px;
  height: 34px;
  font-size: 14px;
}

.history-main {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.history-main p {
  margin: 0;
}

.history-main ul {
  display: grid;
  gap: 4px;
  margin-top: 6px;
  padding: 0;
  list-style: none;
}

.history-action {
  flex: none;
  max-width: 40%;
  text-align: right;
}

/* 手机上操作另起一行，不和内容抢宽度 */
@media (max-width: 640px) {
  .history > li {
    flex-wrap: wrap;
  }

  .history-main {
    flex-basis: calc(100% - 48px);
  }

  .history-action {
    max-width: none;
    margin-left: 48px;
    text-align: left;
  }
}
</style>
