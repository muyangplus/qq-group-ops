<script setup lang="ts">
import type { AdminApiRuleOverridesView } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";

/** 覆盖率总览（只读，平台超管 240）：与机器人 `/rules overrides` 同一数据源。 */
defineProps<{ overrides: AdminApiRuleOverridesView | null; error: string }>();
</script>

<template>
  <h2 class="section-title">覆盖率总览</h2>
  <p class="hint">
    全局默认只影响<b>未覆盖</b>的群；下面是各群显式覆盖的字段（与机器人
    <code>/rules overrides</code> 同一数据源）。
    <span v-if="overrides">
      共 {{ overrides.totalGroups }} 个群 · {{ overrides.totalFields }} 个字段。
    </span>
  </p>
  <p v-if="error" class="error">{{ error }}</p>
  <p
    v-else-if="overrides && overrides.items.length === 0"
    class="hint"
  >
    没有任何群覆盖全局规则（全部继承全局）。
  </p>
  <table v-else-if="overrides" id="rule-overrides" class="table">
    <thead>
      <tr>
        <th>群</th>
        <th>覆盖字段数</th>
        <th>覆盖了哪些字段</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="item in overrides.items" :key="item.groupId">
        <td>
          <EntityLabel :entity="item.group" :fallback="item.groupId" />
        </td>
        <td>{{ item.fieldCount }}</td>
        <td class="reason">
          <code
            v-for="(label, index) in item.labels"
            :key="item.fields[index] ?? index"
            class="chip"
          >
            {{ label }}
          </code>
        </td>
      </tr>
    </tbody>
  </table>
</template>
