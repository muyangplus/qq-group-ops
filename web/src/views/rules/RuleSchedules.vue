<script setup lang="ts">
import { computed, ref } from "vue";

import { adminApi } from "@/api/admin";
import { useTask } from "@/composables/useTask";
import RuleControl from "@/views/rules/RuleControl.vue";
import { ruleField, ruleValueToText } from "@/views/rules/ruleFields";
import {
  SCHEDULE_FIELDS,
  SCHEDULE_MAX_COUNT,
  WEEKDAYS,
  scheduleTimeText,
  toDraft,
  toPayload,
  type RuleSchedule,
  type ScheduleDraft,
} from "@/views/rules/ruleSchedule";
import type { RulesPage } from "@/views/rules/useRulesPage";

/**
 * 分时段：到点自动换成这里写的值，过了时间自动换回来，平时的规则不会被改写。
 *
 * 没列出来的项全天都用平时的值；时段不能重叠，由后端检查。
 */
const props = defineProps<{ page: RulesPage }>();

const saved = computed(() =>
  ((props.page.valueOf("schedules") ?? []) as RuleSchedule[]).map(toDraft),
);
/** 没保存的改动，按群分开存。 */
const drafts = ref<Record<string, ScheduleDraft[]>>({});
const items = computed(() => drafts.value[props.page.groupId] ?? saved.value);
const dirty = computed(
  () => JSON.stringify(items.value) !== JSON.stringify(saved.value),
);
const own = computed(() => props.page.overriddenFields.includes("schedules"));

function write(next: ScheduleDraft[]): void {
  drafts.value = { ...drafts.value, [props.page.groupId]: next };
}

function patch(at: number, change: Partial<ScheduleDraft>): void {
  write(items.value.map((item, index) => (index === at ? { ...item, ...change } : item)));
}

function discard(): void {
  const { [props.page.groupId]: _, ...rest } = drafts.value;
  drafts.value = rest;
}

function add(): void {
  write([...items.value, { start: "23:00", end: "07:00", days: [], texts: {} }]);
}

function toggleDay(at: number, day: number): void {
  const days = items.value[at]?.days ?? [];
  // 一个都不选就是每天；第一次点某天是「只在这天」
  patch(at, {
    days: days.includes(day) ? days.filter((item) => item !== day) : [...days, day].sort(),
  });
}

const defs = SCHEDULE_FIELDS.flatMap((field) => ruleField(field) ?? []);
const chosen = (item: ScheduleDraft) => defs.filter((def) => def.field in item.texts);
const remaining = (item: ScheduleDraft) => defs.filter((def) => !(def.field in item.texts));

/** 新加一项时先填平时的值；开关直接填相反的，不然加了等于没加。 */
function addField(at: number, select: HTMLSelectElement): void {
  const def = ruleField(select.value);
  select.value = "";
  const item = items.value[at];
  if (!def || !item) {
    return;
  }
  const usual = ruleValueToText(def, props.page.valueOf(def.field));
  const text = def.control === "toggle" ? (usual === "on" ? "off" : "on") : usual;
  patch(at, { texts: { ...item.texts, [def.field]: text } });
}

function setField(at: number, field: string, text: string): void {
  patch(at, { texts: { ...items.value[at]?.texts, [field]: text } });
}

function removeField(at: number, field: string): void {
  const { [field]: _, ...texts } = items.value[at]?.texts ?? {};
  patch(at, { texts });
}

const { pending: busy, run } = useTask((text) => props.page.fail(text));

async function save(): Promise<void> {
  await run(async () => {
    const result = await adminApi.updateRules(props.page.groupId, [
      { field: "schedules", value: toPayload(items.value) },
    ]);
    discard();
    await props.page.saved(result.message);
  });
}

async function followGlobal(): Promise<void> {
  await run(async () => {
    const result = await adminApi.resetRuleFields(props.page.groupId, ["schedules"]);
    discard();
    await props.page.saved(result.message);
  });
}
</script>

<template>
  <section v-if="page.view" class="panel pad">
    <h2 class="panel-title">分时段</h2>
    <p class="hint">
      到了时间自动换成下面写的值，过了时间自动换回来。没写的项全天不变。QQ 没有开放「全员禁言」，这里做不到。
    </p>
    <p v-if="!page.isGlobal" class="hint">
      {{
        own
          ? "这个群用自己的时段。"
          : saved.length > 0
            ? "现在跟随全局的时段；这个群单独设置过的项不受影响。改动后只对这个群生效。"
            : "全局也没有设时段。"
      }}
      <button
        v-if="own"
        type="button"
        class="text"
        :disabled="busy || !page.canWrite"
        @click="followGlobal"
      >
        改为跟随全局
      </button>
    </p>

    <p v-if="items.length === 0" class="placeholder">还没有时段，全天用同一套规则。</p>
    <article v-for="(item, at) in items" :key="at" class="schedule">
      <header class="schedule-head">
        <h3>{{ scheduleTimeText(item) }}</h3>
        <button
          type="button"
          class="text"
          :disabled="busy || !page.canWrite"
          @click="write(items.filter((_, index) => index !== at))"
        >
          删掉这个时段
        </button>
      </header>
      <div class="schedule-time">
        <label>
          从
          <input
            type="time"
            :value="item.start"
            :aria-label="`第 ${at + 1} 个时段的开始时间`"
            :disabled="busy || !page.canWrite"
            @change="patch(at, { start: ($event.target as HTMLInputElement).value })"
          />
        </label>
        <label>
          到
          <input
            type="time"
            :value="item.end"
            :aria-label="`第 ${at + 1} 个时段的结束时间`"
            :disabled="busy || !page.canWrite"
            @change="patch(at, { end: ($event.target as HTMLInputElement).value })"
          />
        </label>
        <div class="chips" role="group" aria-label="星期几开始">
          <button
            v-for="day in WEEKDAYS"
            :key="day.value"
            type="button"
            class="chip pick"
            :aria-pressed="item.days.includes(day.value)"
            :disabled="busy || !page.canWrite"
            @click="toggleDay(at, day.value)"
          >
            {{ day.label }}
          </button>
        </div>
        <span v-if="item.days.length === 0" class="hint">没选星期就是每天</span>
      </div>
      <div v-for="def in chosen(item)" :key="def.field" class="schedule-rule">
        <label :for="`schedule-${at}-${def.field}`">
          {{ def.label }}
          <span class="muted-text">平时：{{ page.textOf(def.field) }}</span>
        </label>
        <RuleControl
          :id-prefix="`schedule-${at}`"
          :def="def"
          :model-value="item.texts[def.field] ?? ''"
          :disabled="busy || !page.canWrite"
          @update:model-value="(text) => setField(at, def.field, text)"
        />
        <button
          type="button"
          class="text"
          :aria-label="`不换「${def.label}」`"
          :disabled="busy || !page.canWrite"
          @click="removeField(at, def.field)"
        >
          去掉
        </button>
      </div>
      <select
        v-if="remaining(item).length > 0"
        class="!w-auto"
        :aria-label="`第 ${at + 1} 个时段要换的规则`"
        :disabled="busy || !page.canWrite"
        @change="addField(at, $event.target as HTMLSelectElement)"
      >
        <option value="">加一项要换的规则…</option>
        <option v-for="def in remaining(item)" :key="def.field" :value="def.field">
          {{ def.label }}
        </option>
      </select>
    </article>

    <div class="schedule-actions">
      <button
        type="button"
        class="link"
        :disabled="busy || !page.canWrite || items.length >= SCHEDULE_MAX_COUNT"
        :title="page.canWrite ? '' : page.writeDisabledReason"
        @click="add"
      >
        加一个时段
      </button>
      <template v-if="dirty">
        <button type="button" class="link" :disabled="busy" @click="discard">放弃改动</button>
        <button type="button" :disabled="busy || !page.canWrite" @click="save">保存时段</button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.schedule {
  display: grid;
  gap: 12px;
  margin-top: 16px;
  padding: 16px 18px;
  border: 1px solid var(--line);
  border-radius: min(var(--radius), 16px);
}

.schedule-head,
.schedule-time,
.schedule-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

.schedule-head {
  justify-content: space-between;
}

.schedule-head h3 {
  margin: 0;
  font-size: 16px;
}

.schedule-time label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.schedule-time input {
  width: auto;
}

.schedule-rule {
  display: grid;
  grid-template-columns: minmax(160px, 240px) minmax(0, 1fr) max-content;
  align-items: center;
  gap: 6px 20px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.schedule-rule .muted-text {
  display: block;
}

.schedule-actions {
  margin-top: 16px;
}

@media (max-width: 860px) {
  .schedule {
    padding: 14px;
  }

  .schedule-rule {
    grid-template-columns: minmax(0, 1fr) max-content;
  }

  .schedule-rule > :nth-child(2) {
    grid-row: 2;
    grid-column: 1 / -1;
    justify-self: start;
  }
}
</style>
