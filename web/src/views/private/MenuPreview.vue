<script setup lang="ts">
import type { AdminApiPrivateMenuItem } from "@/api/admin";

/** 私信菜单长什么样：和手机上一样横着排，下面是展开后的每一项和它填进输入框的指令。 */
defineProps<{ items: AdminApiPrivateMenuItem[] }>();

const rows = (item: AdminApiPrivateMenuItem): AdminApiPrivateMenuItem[] => item.items ?? [item];
</script>

<template>
  <dl class="menu">
    <div v-for="(item, index) in items" :key="index">
      <dt>{{ item.name }}</dt>
      <dd v-for="(row, at) in rows(item)" :key="at">
        <template v-if="item.items">{{ row.name }}：</template><code>{{ (row.action ?? "").trim() }}</code>
      </dd>
    </div>
  </dl>
</template>

<style scoped>
.menu {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr));
  max-width: 760px;
  gap: 10px;
  margin: 12px 0 16px;
}

.menu > div {
  display: grid;
  align-content: start;
  gap: 5px;
  padding: 12px 16px;
  border-radius: min(var(--radius), 14px);
  background: var(--sunken);
}

.menu dt {
  font-weight: 700;
}

.menu dd {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
