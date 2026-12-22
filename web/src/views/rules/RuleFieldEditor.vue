<script setup lang="ts">
import { ref, watch } from "vue";

import { adminApi, type AdminApiRuleChange } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import {
  FIELD_HINTS,
  displayRuleValue,
  editableRuleValue,
} from "@/views/rules/ruleFields";
import type { RulesPage } from "@/views/rules/useRulesPage";

/**
 * 改字段：单个字段直接提交，或攒进清单一次改多项。
 *
 * 值由机器人侧的 `parseRuleSetting` 解析：非法值整体拒绝、不留半套（批量会**先全部校验再落库**），
 * 所以提交前先给 **diff**（字段 / 旧值 → 新值）再确认。
 */
const props = defineProps<{ page: RulesPage }>();

const field = ref("");
const value = ref("");

/** 从「覆盖字段」点进来：把当前值带进表单（编辑的语义就是「写一条覆盖」）。 */
function startEdit(name: string): void {
  field.value = name;
  value.value = editableRuleValue(props.page.valueOf(name));
  props.page.succeed("");
}

/** 一项改动的「旧值 → 新值」：旧值取当前生效值，单字段与清单同一口径。 */
function diffOf(item: { field: string; value: string }): {
  before: string;
  after: string;
} {
  return {
    before: displayRuleValue(props.page.valueOf(item.field)),
    after: item.value === "" ? "（清空 / 恢复默认）" : item.value,
  };
}

function clearForm(): void {
  field.value = "";
  value.value = "";
}

// —— 单个字段
const confirming = ref(false);
/** 打开确认框那一刻的 diff（确认期间不跟着输入变）。 */
const diff = ref<{ before: string; after: string } | null>(null);
const { pending: busy, run } = useTask((text) => props.page.fail(text));

function openConfirm(): void {
  if (field.value.trim() === "" || !props.page.canEdit) {
    return;
  }
  diff.value = diffOf({ field: field.value.trim(), value: value.value });
  confirming.value = true;
}

async function confirmUpdate(): Promise<void> {
  await run(async () => {
    const result = await adminApi.updateRule(
      props.page.groupId,
      field.value.trim(),
      value.value,
    );
    props.page.succeed(`${result.message}（字段：${result.fields.join("、") || "—"}）`);
    confirming.value = false;
    clearForm();
    await props.page.load();
    await props.page.loadOverrides();
  });
}

// —— 一次改多项：先把改动攒进清单，再一次性提交（服务端先全校验、再落库）
const pending = ref<Array<{ field: string; value: string }>>([]);
const batchConfirming = ref(false);
/** 上一次批量提交的 diff 回执（服务端算的，与审计同一份）。 */
const lastChanges = ref<AdminApiRuleChange[] | null>(null);
const { pending: batchBusy, run: runBatch } = useTask((text) => props.page.fail(text));

/** 加入清单：同名字段只留最后一次（清单是「待改」而不是历史）。 */
function addPending(): void {
  const name = field.value.trim();
  if (name === "" || !props.page.canEdit) {
    return;
  }
  removePending(name);
  pending.value.push({ field: name, value: value.value });
  clearForm();
  props.page.succeed("");
}

function removePending(name: string): void {
  pending.value = pending.value.filter((item) => item.field !== name);
}

async function confirmBatch(): Promise<void> {
  if (pending.value.length === 0) {
    return;
  }
  await runBatch(async () => {
    const result = await adminApi.updateRules(props.page.groupId, pending.value);
    props.page.succeed(`${result.message}（改了 ${result.changes.length} 个字段）`);
    lastChanges.value = result.changes;
    pending.value = [];
    batchConfirming.value = false;
    props.page.clearError();
    await props.page.load();
    await props.page.loadOverrides();
  });
}

/** 换群：待改清单与上一次的回执都不该跟着搬过去。 */
watch(
  () => props.page.groupId,
  () => {
    pending.value = [];
    lastChanges.value = null;
  },
);
</script>

<template>
  <template v-if="page.view">
    <h2 class="section-title">
      覆盖字段（覆盖中 {{ page.overriddenFields.length }}）
    </h2>
    <p v-if="page.overriddenFields.length === 0" class="hint">
      这个{{ page.isGlobal ? "全局" : "群" }}没有显式覆盖，全部继承默认值。
    </p>
    <ul v-else class="chips">
      <li v-for="name in page.overriddenFields" :key="name">
        <button type="button" class="chip" @click="startEdit(name)">
          {{ name }}
        </button>
      </li>
    </ul>

    <h2 class="section-title">修改一个字段</h2>
    <div class="toolbar">
      <input
        id="rule-field"
        v-model="field"
        type="text"
        list="rule-fields"
        placeholder="字段名，如 keywords / warning"
        :disabled="!page.canEdit"
      />
      <datalist id="rule-fields">
        <option v-for="name in FIELD_HINTS" :key="name" :value="name" />
      </datalist>
      <input
        id="rule-value"
        v-model="value"
        type="text"
        placeholder="新值（清空 = 恢复默认）"
        :disabled="!page.canEdit"
      />
      <button type="button" :disabled="!page.canEdit || field.trim() === ''" @click="openConfirm">
        提交
      </button>
    </div>
    <p class="hint">
      值由机器人侧同一套解析器校验（非法值整体拒绝、不留半套）：开关类填
      <code>on/off</code>，关键词用逗号 / 顿号分隔，禁言时长填秒数。
    </p>

    <h2 class="section-title">一次改多项</h2>
    <p class="hint">
      把几个字段的改动攒进清单、一次提交（服务端<b>先全部校验、再落库</b>：有一项不合法就整体拒绝，
      不会改一半）；确认框里会列出每个字段的<b>旧值 → 新值</b>。
    </p>
    <div class="toolbar">
      <button
        type="button"
        class="link"
        :disabled="!page.canEdit || field.trim() === ''"
        :title="page.canEdit ? '把上面填的字段 / 值加进待改清单' : '改规则需要本群群管理员 130'"
        @click="addPending"
      >
        加入清单
      </button>
      <span v-if="pending.length > 0" class="hint">
        清单 {{ pending.length }} 项
      </span>
    </div>
    <div v-if="pending.length > 0" class="table-wrap">
      <table id="rule-batch" class="table cards">
        <thead>
          <tr>
            <th>字段</th>
            <th>旧值</th>
            <th>新值</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in pending" :key="item.field">
            <td data-label="字段"><code>{{ item.field }}</code></td>
            <td data-label="旧值" class="reason">{{ diffOf(item).before }}</td>
            <td data-label="新值" class="reason">{{ diffOf(item).after }}</td>
            <td data-label="操作">
              <button
                type="button"
                class="link"
                @click="removePending(item.field)"
              >
                移出
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="pending.length > 0" class="toolbar">
      <button
        type="button"
        :disabled="batchBusy || !page.canEdit"
        @click="batchConfirming = true"
      >
        提交 {{ pending.length }} 项
      </button>
      <button
        type="button"
        class="link"
        :disabled="batchBusy"
        @click="pending = []"
      >
        清空清单
      </button>
    </div>
    <p v-if="pending.length > 0" class="hint">
      清单里的「旧值」是按你填的字段名在当前配置里查的；填的是<b>别名</b>时
      （例如 <code>warning</code> → <code>warningMessage</code>），以提交后回执里的 diff 为准。
    </p>
    <p v-if="lastChanges" class="ok">
      上次提交：
      {{
        lastChanges
          .map((change) => `${change.label} ${change.before} → ${change.after}`)
          .join("；")
      }}
    </p>
  </template>

  <ModalDialog
    :open="confirming"
    title="确认修改？"
    :busy="busy"
    :error="page.error"
    confirm-text="确认提交"
    @close="confirming = false"
    @confirm="confirmUpdate"
  >
    <p class="hint">
      {{ page.groupName }} · 字段 <code>{{ field.trim() }}</code>
    </p>
    <p class="diff">
      <span class="before">{{ diff?.before }}</span>
      →
      <span class="after">{{ diff?.after }}</span>
    </p>
    <p class="hint">
      提交后会写一条 <code>admin_api:rule_update</code> 审计，可在「审计查询」里核对。
    </p>
  </ModalDialog>

  <!-- 一次改多项：确认框里逐项列 diff（与审计同一份口径） -->
  <ModalDialog
    :open="batchConfirming"
    title="确认一次改多项？"
    :busy="batchBusy"
    :error="page.error"
    confirm-text="确认提交多项"
    @close="batchConfirming = false"
    @confirm="confirmBatch"
  >
    <p class="hint">
      共 {{ pending.length }} 项：服务端会<b>先全部校验、再落库</b>，
      有一项不合法就整体拒绝（不会改一半）。
    </p>
    <div class="table-wrap">
      <table class="table cards">
        <thead>
          <tr>
            <th>字段</th>
            <th>旧值</th>
            <th>新值</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in pending" :key="item.field">
            <td data-label="字段"><code>{{ item.field }}</code></td>
            <td data-label="旧值" class="reason">{{ diffOf(item).before }}</td>
            <td data-label="新值" class="reason">{{ diffOf(item).after }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="hint">
      {{ page.groupName }} · 提交后写一条 <code>admin_api:rule_update</code> 审计
      （理由里带每个字段的旧值 → 新值）。
    </p>
  </ModalDialog>
</template>
