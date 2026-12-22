<script setup lang="ts">
import { onMounted, watch } from "vue";

import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { GLOBAL_GROUP_ID } from "@/lib/entity";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";
import RuleFieldEditor from "@/views/rules/RuleFieldEditor.vue";
import RuleKeywords from "@/views/rules/RuleKeywords.vue";
import RuleOverridesPanel from "@/views/rules/RuleOverridesPanel.vue";
import RuleReset from "@/views/rules/RuleReset.vue";
import { displayRuleValue } from "@/views/rules/ruleFields";
import { useRulesPage } from "@/views/rules/useRulesPage";

/**
 * 规则编辑（E2-c + 收尾批次 E）。
 *
 * 口径（docs/ADMIN-API.md 的 E1-g / E1-d / E1-s）：
 * - **读**：本群审核员 120 起（全局规则要平台超管）；
 * - **写**：本群群管理员 130 起（全局规则要平台超管），`PUT /api/rules { group, field, value }`
 *   或**一次改多项** `{ group, updates: [{ field, value }] }`；
 * - 值由机器人侧的 `parseRuleSetting` 解析：非法值整体拒绝、不留半套（批量会**先全部校验再落库**），
 *   所以提交前先给 **diff**（字段 / 旧值 → 新值）再确认；
 * - **覆盖率总览**（平台超管 240，只读）：哪些群覆盖了哪些字段 —— 与机器人
 *   `/rules overrides` 同一数据源。
 *
 * 页面按区块拆在 `views/rules/`：总览 / 改字段 / 关键词 / 恢复继承，共用 `useRulesPage`。
 */
const session = useSessionStore();
const { groupIds, groupsAt } = useGroupScope();
const page = useRulesPage();

/** 默认选中第一个自己能改的群；超管额外给一个「全局规则」。规则由下面的 watch 拉取。 */
onMounted(() => {
  page.groupId =
    groupsAt(GROUP_ADMIN_LEVEL)[0] ??
    groupIds.value[0] ??
    (session.isSuperAdmin ? GLOBAL_GROUP_ID : "");
  void page.loadOverrides();
});

watch(
  () => page.groupId,
  () => {
    page.clearReceipts();
    void page.load();
  },
);
</script>

<template>
  <section class="card">
    <h1>规则编辑</h1>

    <div class="toolbar">
      <span class="field">
        <label for="rules-group">群</label>
        <GroupSelect
          id="rules-group"
          v-model="page.groupId"
          :group-ids="groupIds"
        >
          <!-- `__default__` = 全局默认规则 -->
          <option v-if="session.isSuperAdmin" :value="GLOBAL_GROUP_ID">
            全局默认（平台超管）
          </option>
        </GroupSelect>
      </span>
      <button type="button" class="link" :disabled="page.loading" @click="page.load">
        刷新
      </button>
      <span v-if="!page.canEdit" class="hint">
        只读（改规则需要本群群管理员 130{{ page.isGlobal ? " / 平台超管 240" : "" }}）
      </span>
    </div>

    <p v-if="page.groupId !== ''" class="hint">
      当前群 <EntityLabel :entity="page.view?.group" :fallback="page.groupName" />
    </p>

    <PageFeedback
      :error="page.error"
      :notice="page.notice"
      :loading="page.loading"
      :empty="page.view === null"
      empty-text="你名下没有可以查看规则的群。"
    />

    <RuleOverridesPanel
      v-if="session.isSuperAdmin"
      :overrides="page.overrides"
      :error="page.overridesError"
    />

    <RuleFieldEditor :page="page" />
    <RuleKeywords :page="page" />
    <RuleReset :page="page" />

    <template v-if="page.view">
      <h2 class="section-title">生效配置</h2>
      <div class="table-wrap">
        <table class="table">
          <tbody>
            <tr v-for="(v, k) in page.view.effective ?? {}" :key="k">
              <th class="nowrap">{{ k }}</th>
              <td class="reason">{{ displayRuleValue(v) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!page.view.effective" class="hint">
        当前连的是只读巡检进程：它没有机器人内存态，只能给出覆盖字段。
      </p>
    </template>
  </section>
</template>
