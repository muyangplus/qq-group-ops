<script setup lang="ts">
import type { AdminApiRuleOverridesView } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";

/** 覆盖率总览（只读，平台超管 240）：与机器人 `/rules overrides` 同一数据源。 */
defineProps<{ overrides: AdminApiRuleOverridesView | null; error: string }>();
</script>

<template>
  <h2 class="section-title">单独设置规则的群</h2>
  <p class="section-sub">
    修改全局默认仅影响未单独设置的群。
    <template v-if="overrides">共 {{ overrides.totalGroups }} 个群 · {{ overrides.totalFields }} 个字段。</template>
  </p>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="overrides && overrides.items.length === 0" class="panel placeholder">
    暂无单独设置的群，全部使用全局默认。
  </p>
  <div v-else-if="overrides" class="table-wrap fold">
    <table id="rule-overrides" class="table cards">
      <thead>
        <tr>
          <th>群</th>
          <th class="num">项数</th>
          <th>单独设置的项</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in overrides.items" :key="item.groupId">
          <td data-label="群">
            <EntityLabel :entity="item.group" :fallback="item.groupId" />
          </td>
          <td data-label="项数" class="num">{{ item.fieldCount }}</td>
          <td data-label="单独设置的项">
            <ul class="chips">
              <li
                v-for="(label, index) in item.labels"
                :key="item.fields[index] ?? index"
                class="chip"
              >
                {{ label }}
              </li>
            </ul>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
