<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";

import { adminApi } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import RuleControl from "@/views/rules/RuleControl.vue";
import {
  RULE_SECTIONS,
  describeJoinPolicy,
  describeRuleText,
  displayRuleValue,
  isKnownRule,
  isRuleVisible,
  ruleField,
  ruleTextToValue,
  ruleValueToText,
  type RuleFieldDef,
} from "@/views/rules/ruleFields";
import type { RulesPage } from "@/views/rules/useRulesPage";

/**
 * 全部规则字段的表单：直接改，底部攒着「改了几项」，确认时给出 **diff** 再一次提交。
 *
 * 服务端**先全部校验、再落库**：有一项不合法就整体拒绝，不会改一半；
 * 失败时草稿都还在，改好那一项再提交即可。
 */
const props = defineProps<{ page: RulesPage }>();

/** 改过、还没提交的值，按群分开存：切到别的群再切回来还在。 */
const drafts = ref<Record<string, Record<string, string>>>({});

function baseText(def: RuleFieldDef): string {
  return ruleValueToText(def, props.page.valueOf(def.field));
}

function textOf(def: RuleFieldDef): string {
  return drafts.value[props.page.groupId]?.[def.field] ?? baseText(def);
}

/** 按字段名取当前文本（含没保存的改动）；读不到就是空串。 */
function textOfField(field: string): string {
  const def = ruleField(field);
  return def && props.page.valueOf(field) !== undefined ? textOf(def) : "";
}

/** 跟着没保存的改动一起变：改之前就能看到会怎样。 */
const joinPolicy = computed(() => describeJoinPolicy(textOfField));

const sections = useTemplateRef<HTMLElement[]>("sections");
function jump(at: number): void {
  sections.value?.[at]?.scrollIntoView?.({ behavior: "smooth", block: "start" });
}

/** 改回原样就不算改动。 */
function setText(def: RuleFieldDef, text: string): void {
  const own = { ...drafts.value[props.page.groupId] };
  if (text.trim() === baseText(def).trim()) {
    delete own[def.field];
  } else {
    own[def.field] = text;
  }
  drafts.value = { ...drafts.value, [props.page.groupId]: own };
}

function discard(): void {
  drafts.value = { ...drafts.value, [props.page.groupId]: {} };
}

const diff = computed(() =>
  RULE_SECTIONS.flatMap((section) => section.fields)
    .filter((def) => drafts.value[props.page.groupId]?.[def.field] !== undefined)
    .map((def) => ({
      def,
      before: describeRuleText(def, baseText(def)),
      after: describeRuleText(def, textOf(def)),
    })),
);
const isDirty = (field: string): boolean => diff.value.some((item) => item.def.field === field);

/** 后端有、页面没有控件的字段：只读列出来，不悄悄藏掉。 */
const extraFields = computed(() =>
  Object.entries({ ...props.page.view?.effective, ...props.page.view?.override }).filter(
    ([field]) => !isKnownRule(field),
  ),
);

const confirming = ref(false);
const { pending: busy, run } = useTask((text) => props.page.fail(text));

async function confirmSave(): Promise<void> {
  if (diff.value.length === 0) {
    return;
  }
  await run(async () => {
    const result = await adminApi.updateRules(
      props.page.groupId,
      diff.value.map(({ def }) => ({
        field: def.field,
        value: ruleTextToValue(def, textOf(def)),
      })),
    );
    // 回执用服务端算的前后值，和审计里写的是同一份
    props.page.succeed(
      `${result.message}${result.changes
        .map((change) => `${change.label}：${change.before} → ${change.after}`)
        .join("；")}`,
    );
    confirming.value = false;
    discard();
    props.page.clearError();
    await props.page.load();
    await props.page.loadOverrides();
  });
}

// —— 单个字段恢复继承：删掉本群的设置，回到上一级的值
const resetTarget = ref<RuleFieldDef | null>(null);
const { pending: resetBusy, run: runReset } = useTask((text) => props.page.fail(text));

async function confirmReset(): Promise<void> {
  const def = resetTarget.value;
  if (def === null) {
    return;
  }
  await runReset(async () => {
    const result = await adminApi.resetRuleFields(props.page.groupId, [def.field]);
    resetTarget.value = null;
    setText(def, baseText(def));
    await props.page.applyReset(result.message, result.overriddenFields);
    await props.page.loadOverrides();
  });
}
</script>

<template>
  <template v-if="page.view">
    <nav class="chips mb-4" aria-label="跳到">
      <button
        v-for="(section, at) in RULE_SECTIONS"
        :key="section.title"
        type="button"
        class="chip pick"
        @click="jump(at)"
      >
        {{ section.title }}
      </button>
    </nav>
    <div class="rule-sections">
      <section
        v-for="section in RULE_SECTIONS"
        :key="section.title"
        ref="sections"
        class="panel rule-section"
      >
        <header>
          <h2 class="panel-title">{{ section.title }}</h2>
          <p v-if="section.hint" class="hint">{{ section.hint }}</p>
          <p v-if="section.title === '入群审批' && joinPolicy" id="join-policy" class="policy">
            现在的效果：{{ joinPolicy }}
          </p>
        </header>
        <div
          v-for="def in section.fields.filter((item) => isRuleVisible(item.field, textOfField))"
          :key="def.field"
          class="rule-row"
          :class="{ dirty: isDirty(def.field), short: def.control === 'toggle' }"
        >
          <div class="rule-name">
            <label :for="`rule-${def.field}`">{{ def.label }}</label>
            <p v-if="def.hint" class="muted-text">{{ def.hint }}</p>
          </div>
          <div class="rule-value">
            <RuleControl
              :def="def"
              :model-value="textOf(def)"
              :disabled="!page.canEdit || busy"
              @update:model-value="(text) => setText(def, text)"
            />
          </div>
          <div class="rule-source">
            <span v-if="isDirty(def.field)" class="badge warning">未保存</span>
            <template v-else-if="page.overriddenFields.includes(def.field)">
              <span>{{ page.isGlobal ? "已改过" : "本群设置" }}</span>
              <button
                v-if="page.canWrite"
                type="button"
                class="text"
                :title="page.isGlobal ? '改回内置默认值' : '删掉本群设置，改用全局默认'"
                @click="resetTarget = def"
              >
                恢复
              </button>
            </template>
            <span v-else class="hint">{{ page.isGlobal ? "内置默认" : "全局默认" }}</span>
          </div>
        </div>
        <!-- 名单的导入、删除立即生效，不走下面的「检查并保存」 -->
        <slot v-if="section.title === '入群审批'" name="join-list" />
        <!-- 关键词逐条增删，放在消息审核里面 -->
        <slot v-if="section.title === '消息审核'" name="keywords" />
      </section>

      <section v-if="extraFields.length > 0" class="panel pad">
        <h2 class="panel-title">其他字段（只读）</h2>
        <dl class="facts">
          <template v-for="[name, value] in extraFields" :key="name">
            <dt><code>{{ name }}</code></dt>
            <dd>{{ displayRuleValue(value) }}</dd>
          </template>
        </dl>
      </section>
    </div>

    <div v-if="diff.length > 0" id="rule-save-bar" class="save-bar">
      <span>改了 {{ diff.length }} 项，还没保存</span>
      <button type="button" class="link" :disabled="busy" @click="discard">放弃</button>
      <button type="button" :disabled="busy || !page.canEdit" @click="confirming = true">
        检查并保存
      </button>
    </div>
  </template>

  <ModalDialog
    :open="confirming"
    title="保存这些改动？"
    :busy="busy"
    :error="page.error"
    confirm-text="确认保存"
    @close="confirming = false"
    @confirm="confirmSave"
  >
    <p>
      {{ page.groupName }}<template v-if="page.isGlobal">：所有没有单独设置的群会一起变</template>
    </p>
    <dl id="rule-diff" class="diff">
      <template v-for="item in diff" :key="item.def.field">
        <dt>{{ item.def.label }}</dt>
        <dd>
          <span class="before">{{ item.before }}</span> →
          <span class="after">{{ item.after }}</span>
        </dd>
      </template>
    </dl>
    <p class="muted-text">有一项不合法就整体不保存；保存后会记入审计。</p>
  </ModalDialog>

  <ModalDialog
    :open="resetTarget !== null"
    title="恢复这一项？"
    :busy="resetBusy"
    :error="page.error"
    confirm-text="确认恢复"
    @close="resetTarget = null"
    @confirm="confirmReset"
  >
    <p v-if="resetTarget">
      {{ page.groupName }}的「{{ resetTarget.label }}」会改回{{
        page.isGlobal ? "内置默认值" : "全局默认"
      }}。现在的值是
      <b>{{ describeRuleText(resetTarget, baseText(resetTarget)) }}</b>，想用回来可以在「改动记录」里改回。
    </p>
  </ModalDialog>
</template>

<style scoped>
.rule-sections {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
}

.rule-sections > .panel {
  margin-top: 0;
}

/* 宽屏排两列，免得名称、控件和来源隔得太远 */
@media (min-width: 1700px) {
  .rule-sections {
    display: block;
    columns: 2;
    column-gap: 18px;
  }

  .rule-sections > .panel {
    break-inside: avoid;
    margin-bottom: 18px;
  }
}

.rule-section {
  overflow: hidden;
}

.rule-section header {
  padding: 18px 24px 14px;
}

.rule-section {
  scroll-margin-top: 80px; /* 让开吸顶的标题行 */
}

.policy {
  margin-top: 8px;
  padding: 9px 14px;
  border-radius: 12px;
  background: var(--brand-soft);
}

.rule-row {
  display: grid;
  grid-template-columns: minmax(180px, 260px) minmax(0, 1fr) 110px;
  align-items: start;
  gap: 8px 24px;
  padding: 13px 24px;
  border-top: 1px solid var(--line);
}

.rule-row.dirty {
  background: var(--warning-soft);
}

.rule-name label {
  line-height: 24px;
}

.rule-value {
  min-width: 0;
  max-width: 620px;
}

.rule-source {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-height: 24px;
  font-size: 13px;
}

.save-bar {
  position: sticky;
  bottom: 16px;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 20px;
  padding: 10px 12px 10px 20px;
  border-radius: min(var(--radius), 18px);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-pop);
}

.save-bar span {
  margin-right: auto;
}

@media (max-width: 860px) {
  .rule-section header {
    padding: 12px 14px 10px;
  }

  .rule-row {
    grid-template-columns: minmax(0, 1fr) max-content;
    padding: 11px 14px;
  }

  /* 名称 + 来源一行，控件占满下一行；开关短，直接放在名称右边 */
  .rule-value {
    grid-row: 2;
    grid-column: 1 / -1;
  }

  .rule-row.short .rule-value {
    grid-row: 1;
    grid-column: 2;
  }

  .rule-row.short .rule-source {
    grid-row: 2;
    grid-column: 1 / -1;
    justify-content: flex-start;
    min-height: 0;
  }

  /* 开关多，默认项的来源就不再占一行 */
  .rule-row.short .rule-source > .hint {
    display: none;
  }

  .save-bar {
    bottom: 88px;
    padding-left: 14px;
  }
}
</style>
