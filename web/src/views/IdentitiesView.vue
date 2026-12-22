<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiIdentitiesView,
  type AdminApiIdentityItem,
} from "@/api/admin";
import PageFeedback from "@/components/PageFeedback.vue";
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
  <section class="card">
    <h1>身份</h1>
    <p class="hint">
      群号 ↔ 群 ID、QQ号 ↔ openid 的映射（只读）。排查「这个人是谁 / 这个群号对应哪个群」时用；
      <b>代绑（<code>/bind user</code>、<code>/bind groupid</code>）的写操作刻意不搬</b> ——
      那是高权限动作，留在机器人里更安全。门槛：平台超管（240）。
    </p>

    <p v-if="!allowed" class="hint">需要平台超管（240）才能看这个页面。</p>

    <template v-else>
      <div class="toolbar">
        <span class="field">
          <label for="identity-filter">过滤</label>
          <input
            id="identity-filter"
            v-model="filter"
            placeholder="群号 / QQ号 / openid"
            title="按展示号或内部 ID 过滤（纯前端）"
          />
        </span>
        <button type="button" class="link" :disabled="loading" @click="load">刷新</button>
        <span class="hint">
          用户 {{ users.length }} / {{ view?.users.length ?? 0 }} · 群
          {{ groups.length }} / {{ view?.groups.length ?? 0 }}
        </span>
      </div>

      <PageFeedback
        :error="error"
        :loading="loading"
        :empty="view === null"
      />

      <template v-if="view">
        <template v-for="section in sections" :key="section.title">
          <h2 class="section-title">{{ section.title }}</h2>
          <p v-if="section.rows.length === 0" class="placeholder">
            还没有绑定（或都被过滤掉了）。
          </p>
          <div v-else class="table-wrap">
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
                <tr v-for="row in section.rows" :key="row.officialId">
                  <td data-label="{{ section.external }}">{{ row.externalId }}</td>
                  <td :data-label="section.official" class="mono">{{ row.officialId }}</td>
                  <td data-label="首次绑定" class="nowrap">{{ formatDateTime(row.createdAt) }}</td>
                  <td data-label="最近改绑" class="nowrap">{{ formatDateTime(row.updatedAt) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>
    </template>
  </section>
</template>
