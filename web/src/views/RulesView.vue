<script setup lang="ts">
import { onMounted, watch } from "vue";

import GroupSelect from "@/components/GroupSelect.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { GLOBAL_GROUP_ID } from "@/lib/entity";
import { useScopeStore } from "@/stores/scope";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";
import RuleFieldEditor from "@/views/rules/RuleFieldEditor.vue";
import RuleJoinList from "@/views/rules/RuleJoinList.vue";
import RuleKeywords from "@/views/rules/RuleKeywords.vue";
import RuleOverridesPanel from "@/views/rules/RuleOverridesPanel.vue";
import RuleReset from "@/views/rules/RuleReset.vue";
import { useRulesPage } from "@/views/rules/useRulesPage";

/**
 * 规则编辑（E2-c + 收尾批次 E）。
 *
 * 口径（docs/ADMIN-API.md 的 E1-g / E1-d / E1-s）：
 * - **读**：本群审核员 120 起（全局规则要平台超管）；
 * - **写**：本群群管理员 130 起（全局规则要平台超管），`PUT /api/rules { group, field, value }`
 *   页面统一用**一次改多项** `{ group, updates: [{ field, value }] }`；
 * - 值由机器人侧的 `parseRuleSetting` 解析：非法值整体拒绝、不留半套（批量会**先全部校验再落库**），
 *   所以提交前先给 **diff**（字段 / 旧值 → 新值）再确认；
 * - **覆盖率总览**（平台超管 240，只读）：哪些群覆盖了哪些字段 —— 与机器人
 *   `/rules overrides` 同一数据源。
 *
 * 页面按区块拆在 `views/rules/`：字段表单 / 关键词 / 整群恢复 / 各群设置总览，共用 `useRulesPage`。
 */
const session = useSessionStore();
const { groupIds, groupsAt } = useGroupScope();
const scope = useScopeStore();
const page = useRulesPage();

/** 默认选中第一个自己能改的群；超管额外给一个「全局规则」。规则由下面的 watch 拉取。 */
onMounted(() => {
  page.groupId = scope.initial(
    groupIds.value,
    groupsAt(GROUP_ADMIN_LEVEL)[0] ??
      groupIds.value[0] ??
      (session.isSuperAdmin ? GLOBAL_GROUP_ID : ""),
  );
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
  <section>
    <PageHead title="群规则" sub="入群怎么审、消息怎么管。没单独设置的项跟随全局默认。">
      <GroupSelect id="rules-group" v-model="page.groupId" :group-ids="groupIds">
        <!-- `__default__` = 全局默认规则 -->
        <option v-if="session.isSuperAdmin" :value="GLOBAL_GROUP_ID">全局默认</option>
      </GroupSelect>
      <button type="button" class="link" :disabled="page.loading" @click="page.load">刷新</button>
      <template #help>
        <p>
          和在机器人里发 <code>/rules</code> 改的是同一份规则，保存后立即生效，并记一条
          <code>admin_api:rule_update</code> 审计。
        </p>
        <p>查看需要本群审核员（120），修改需要本群群管理员（130），全局默认只有平台超管（240）能改。</p>
        <p>关键词会自动去掉首尾空格、去重并排序，单条最长 50 字；已存在或不存在的词会列为「跳过」。</p>
      </template>
    </PageHead>

    <p v-if="page.view && !page.canEdit" class="warning">
      你在这个群只能查看，修改需要群管理员（130）。
    </p>
    <p v-if="page.view && !page.view.effective" class="warning">
      现在连的是只读巡检进程，只能看到单独设置过的项，其余显示为空。
    </p>

    <PageFeedback
      :error="page.error"
      :notice="page.notice"
      :loading="page.loading"
      :empty="page.view === null"
      empty-text="你名下没有可以查看规则的群。"
    />

    <div class="stack">
      <RuleFieldEditor :page="page">
        <template #join-list><RuleJoinList :page="page" /></template>
        <template #keywords><RuleKeywords :page="page" /></template>
      </RuleFieldEditor>
      <RuleReset :page="page" />
    </div>

    <RuleOverridesPanel
      v-if="session.isSuperAdmin"
      :overrides="page.overrides"
      :error="page.overridesError"
    />
  </section>
</template>
