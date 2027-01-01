<script setup lang="ts">
import { computed, onMounted, ref, toRef, watch } from "vue";

import GroupSelect from "@/components/GroupSelect.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useQuerySync } from "@/composables/useQuerySync";
import { GLOBAL_GROUP_ID } from "@/lib/entity";
import { useScopeStore } from "@/stores/scope";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";
import RuleFieldEditor from "@/views/rules/RuleFieldEditor.vue";
import RuleJoinList from "@/views/rules/RuleJoinList.vue";
import RuleHistory from "@/views/rules/RuleHistory.vue";
import RuleKeywords from "@/views/rules/RuleKeywords.vue";
import RuleOverridesPanel from "@/views/rules/RuleOverridesPanel.vue";
import RuleReset from "@/views/rules/RuleReset.vue";
import { rulesText } from "@/views/rules/ruleSchedule";
import RuleSchedules from "@/views/rules/RuleSchedules.vue";
import RuleTry from "@/views/rules/RuleTry.vue";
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
 * 页面按区块拆在 `views/rules/`：字段表单 / 关键词 / 整群恢复 / 分时段 / 试一试 / 改动记录 / 各群设置总览，共用 `useRulesPage`。
 */
const session = useSessionStore();
const { groupIds, groupsAt } = useGroupScope();
const scope = useScopeStore();
const page = useRulesPage();

const TABS = [
  { value: "fields", label: "规则" },
  { value: "schedules", label: "时段规则" },
  { value: "try", label: "规则测试" },
  { value: "history", label: "改动记录" },
] as const;
const tab = ref<(typeof TABS)[number]["value"]>("fields");

useQuerySync(
  { group: toRef(page, "groupId"), tab },
  {
    // 换群由下面的 watch 拉取，换标签不用拉
    reload: () => undefined,
    allowed: {
      group: session.isSuperAdmin ? [...groupIds.value, GLOBAL_GROUP_ID] : groupIds.value,
      tab: TABS.map(({ value }) => value),
    },
  },
);

/** 正在某个时段里：表单上写的是平时的值，要说清楚现在用的不是它。 */
const activeNow = computed(() => {
  const active = page.view?.activeSchedule;
  if (!active) {
    return "";
  }
  return Object.keys(active.rules).length > 0
    ? `当前处于「${active.time}」时段，临时使用：${rulesText(active.rules)}。`
    : `当前处于全局的「${active.time}」时段，但相关项在该群均有单独设置，仍使用该群设置。`;
});

/** 默认选中第一个自己能改的群；超管额外给一个「全局规则」。规则由下面的 watch 拉取。 */
onMounted(() => {
  if (page.groupId === "") {
    page.groupId = scope.initial(
      groupIds.value,
      groupsAt(GROUP_ADMIN_LEVEL)[0] ??
        groupIds.value[0] ??
        (session.isSuperAdmin ? GLOBAL_GROUP_ID : ""),
    );
  } else {
    // 地址里已经写了群：值没变过，下面的 watch 不会触发
    void page.load();
  }
  void page.loadOverrides();
});

/** 上一个标签里的「已保存」不该跟过来。 */
watch(tab, () => {
  page.succeed("");
  page.clearError();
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
    <PageHead title="群规则" sub="设置入群审核和消息管理规则。未单独设置的项跟随全局默认。">
      <GroupSelect id="rules-group" v-model="page.groupId" :group-ids="groupIds">
        <!-- `__default__` = 全局默认规则 -->
        <option v-if="session.isSuperAdmin" :value="GLOBAL_GROUP_ID">全局默认</option>
      </GroupSelect>
      <RefreshButton :busy="page.loading" @click="page.load" />
      <template #help>
        <p>
          与在机器人中发送 <code>/rules</code> 使用同一份规则，保存后立即生效，并记入
          <code>admin_api:rule_update</code> 审计。
        </p>
        <p>查看需要本群审核员（120），修改需要本群群管理员（130），全局默认仅全局超管（240）可修改。</p>
        <p>关键词会自动移除首尾空格、去重并排序，单条最长 50 字；已存在或不存在的词会列为「跳过」。</p>
      </template>
    </PageHead>

    <p v-if="page.view && !page.canEdit" class="warning">
      当前账号在该群仅可查看，修改需要群管理员（130）权限。
    </p>
    <p v-if="page.view && !page.view.effective" class="warning">
      当前连接的是只读巡检进程，仅显示单独设置的项，其余显示为空。
    </p>

    <PageFeedback
      :error="page.error"
      :notice="page.notice"
      :loading="page.loading"
      :empty="page.view === null"
      empty-text="当前账号没有可查看规则的群。"
    />

    <SegmentTabs v-if="page.view" v-model="tab" class="mb-4" :options="TABS" label="群规则的内容" />
    <p v-if="activeNow" id="rule-active-schedule" class="warning">{{ activeNow }}</p>

    <!-- 用 v-show：切走再切回来，没保存的改动还在 -->
    <div v-show="tab === 'fields'" class="stack">
      <RuleFieldEditor :page="page">
        <template #join-list><RuleJoinList :page="page" /></template>
        <template #keywords><RuleKeywords :page="page" /></template>
      </RuleFieldEditor>
      <RuleReset :page="page" />
    </div>

    <RuleSchedules v-show="tab === 'schedules'" :page="page" />
    <RuleTry v-if="tab === 'try'" :page="page" />
    <RuleHistory v-if="tab === 'history'" :page="page" />

    <RuleOverridesPanel
      v-if="session.isSuperAdmin && tab === 'fields'"
      :overrides="page.overrides"
      :error="page.overridesError"
    />
  </section>
</template>
