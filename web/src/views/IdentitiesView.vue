<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";

import {
  adminApi,
  type AdminApiIdentitiesView,
  type AdminApiIdentityItem,
} from "@/api/admin";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useTask } from "@/composables/useTask";
import { formatDateTime } from "@/lib/format";
import { useSessionStore } from "@/stores/session";

/**
 * 身份映射只读（P3）。
 *
 * 只回答「这个群号对应哪个群 ID / 这个 QQ号是谁 / 什么时候绑的」——
 * `/bind user`、`/bind groupid`（代绑任意主体）的**写**刻意不搬：那是高权限动作，
 * 留在机器人里更安全（后台只做排查用的展示）。
 *
 * 门槛：平台超管 240（与 `/perm` 同档，身份映射是平台级数据）。
 */
const session = useSessionStore();

const view = ref<AdminApiIdentitiesView | null>(null);
const error = ref("");
const filter = ref("");
const { pending: loading, run } = useTask((text) => {
  error.value = text;
});

const allowed = computed(() => session.isSuperAdmin);

function matches(row: AdminApiIdentityItem): boolean {
  const keyword = filter.value.trim().toLowerCase();
  if (keyword.length === 0) {
    return true;
  }
  return (
    row.officialId.toLowerCase().includes(keyword) ||
    row.externalId.toLowerCase().includes(keyword) ||
    row.entity.label.toLowerCase().includes(keyword)
  );
}

const users = computed(() => (view.value?.users ?? []).filter(matches));
const groups = computed(() => (view.value?.groups ?? []).filter(matches));
/** 绑定的人可能有几千个，全画出来会卡：先画这么多，要看再加；查找仍然查全部。 */
const PAGE_SIZE = 100;
const shown = ref(PAGE_SIZE);
watch(filter, () => {
  shown.value = PAGE_SIZE;
});
/** 两张表列结构一样，只有标题与列名不同。 */
const sections = computed(() => [
  { title: "QQ号 ↔ openid", external: "QQ号", official: "openid", rows: users.value },
  { title: "群号 ↔ 群 ID", external: "群号", official: "群 ID", rows: groups.value },
]);

async function load(): Promise<void> {
  if (!allowed.value) {
    return;
  }
  await run(async () => {
    view.value = await adminApi.identities();
    error.value = "";
  });
}

onMounted(load);
</script>

<template>
  <section>
    <PageHead title="身份" sub="查询 QQ号或群号在机器人中对应的内部 ID。仅供查看，不可修改。">
      <RefreshButton v-if="allowed" :busy="loading" @click="load" />
      <template v-if="allowed" #help>
        <p>
          代绑（<code>/bind user</code>、<code>/bind groupid</code>）权限要求较高，只能在机器人中执行。
        </p>
      </template>
    </PageHead>

    <p v-if="!allowed" class="panel placeholder">查看此页面需要全局超管（240）权限。</p>

    <template v-else>
      <div class="filters">
        <span class="field grow">
          <label for="identity-filter">查找</label>
          <input
            id="identity-filter"
            v-model="filter"
            type="search"
            placeholder="QQ号、群号或 openid"
          />
        </span>
      </div>

      <PageFeedback
        :error="error"
        :loading="loading"
        :empty="view === null"
      />

      <template v-if="view">
        <template v-for="section in sections" :key="section.title">
          <h2 class="section-title">
            {{ section.title }} <span class="hint">{{ section.rows.length }} 条</span>
          </h2>
          <p v-if="section.rows.length === 0" class="panel placeholder">
            {{ filter.trim() ? "未找到匹配结果。" : "暂无绑定记录。" }}
          </p>
          <div v-else class="table-wrap fold">
            <table class="table cards">
              <thead>
                <tr>
                  <th>{{ section.external }}</th>
                  <th>{{ section.official }}</th>
                  <th>首次绑定</th>
                  <th>最近改绑</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in section.rows.slice(0, shown)" :key="row.officialId">
                  <td :data-label="section.external" class="strong">{{ row.externalId }}</td>
                  <td :data-label="section.official"><span class="mono">{{ row.officialId }}</span></td>
                  <td data-label="首次绑定" class="nowrap">{{ formatDateTime(row.createdAt) }}</td>
                  <td data-label="最近改绑" class="nowrap">{{ formatDateTime(row.updatedAt) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="section.rows.length > shown" class="mt-3 text-center">
            <button type="button" class="link" @click="shown += PAGE_SIZE">
              再显示 {{ Math.min(PAGE_SIZE, section.rows.length - shown) }} 条
            </button>
          </p>
        </template>
      </template>
    </template>
  </section>
</template>

<style scoped>
.grow {
  flex: 0 1 360px;
}
</style>
