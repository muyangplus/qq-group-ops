<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { adminApi, type AdminApiAuditRecord } from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope, useRequiredGroupFilter } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { entityLabel, isEmptyGroupRef } from "@/lib/entity";
import { formatDateTime } from "@/lib/format";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 审计查询（E2-c）。
 *
 * 口径（docs/ADMIN-API.md 的 E1-g）：平台超管可以不选群查全量；
 * 其余人**必须选一个自己够审核员（120）的群**（服务端不带 `?group=` 会回 400）。
 *
 * 展示口径（E2-e）：正文只出「群号 / QQ号 → 短码」，完整官方长码收进每行末尾的「详情」。
 */
const session = useSessionStore();
const { groupIds } = useGroupScope();
/** 非超管必须选群：默认选第一个够审核员的群，省得先撞一次 400。 */
const needsGroup = computed(() => !session.isSuperAdmin);
const { groupFilter, ensureGroup } = useRequiredGroupFilter(
  MODERATOR_LEVEL,
  "你在任何群里都没有审核员（120）权限，看不到审计记录。",
);
const actorFilter = ref("");
const targetFilter = ref("");
const actionFilter = ref("");
/** 时间范围：`YYYY-MM-DD`（本地日；`to` 含当天）——服务端也认 ISO 时间，坏值回 400。 */
const fromFilter = ref("");
const toFilter = ref("");
/** 只看「被拒」的记录（`status=rejected`）：一眼看清哪些动作没生效。 */
const rejectedOnly = ref(false);

const { items, total, page, totalPages, loading, error, load, search, goto } =
  usePagedList<AdminApiAuditRecord>({
    pageSize: 30,
    guard: ensureGroup,
    fetch: (paging) =>
      adminApi.audit({
        ...paging,
        group: groupFilter.value || undefined,
        actor: actorFilter.value.trim() || undefined,
        target: targetFilter.value.trim() || undefined,
        action: actionFilter.value.trim() || undefined,
        ...(rejectedOnly.value ? { status: "rejected" } : {}),
        from: fromFilter.value || undefined,
        to: toFilter.value || undefined,
      }),
  });

onMounted(load);

/** 「详情」折叠区里的一行：展示名 + 完整官方长码（或审计记录 id），等宽显示。 */
interface AuditIdRow {
  label: string;
  name: string;
  value: string;
}

/**
 * 一行的完整 id（群 / 操作人 / 操作对象 + 记录 id）。
 *
 * 官方长码（32 位十六进制）只在这里出现，正文单元格一律用展示名；
 * 平台级动作的群 id 是空串（匿名化之类根本没有群），这时只列平台范围 / 操作人 / 对象 / 记录。
 */
function auditIdRows(record: AdminApiAuditRecord): AuditIdRow[] {
  const rows: AuditIdRow[] = [];
  if (isEmptyGroupRef(record.group)) {
    rows.push({ label: "范围", name: "平台全局", value: "（无群）" });
  } else {
    rows.push({
      label: "群",
      name: entityLabel(record.group, record.groupId),
      value: record.group.officialId,
    });
  }
  rows.push({
    label: "操作人",
    name: entityLabel(record.actor, record.actorId),
    value: record.actor.officialId,
  });
  if (record.target && record.targetUserId !== undefined) {
    rows.push({
      label: "操作对象",
      name: entityLabel(record.target, record.targetUserId),
      value: record.target.officialId,
    });
  }
  rows.push({ label: "审计记录", name: "", value: record.recordId });
  return rows;
}
</script>

<template>
  <section>
    <PageHead title="审计" sub="谁在什么时候做了什么、成功还是被拒。">
      <GroupSelect
        id="audit-group"
        v-model="groupFilter"
        :group-ids="groupIds"
        :empty-label="needsGroup ? undefined : '全部群'"
        @change="search"
      />
      <!--
        导出走**同源下载链接**（靠 cookie 鉴权，所以用 <a> 而不是 fetch）：
        默认那份是脱敏的（actor / target 只留首字符，与指令层 `/export audit` 同口径）；
        「含完整 openid」那份更进一步 —— 服务端要求平台超管 240，而且两种都写审计。
        **注意**：导出的筛选面只有「群 / 全量」，不跟随下面的时间 / 对象 / 状态筛选
        （服务端按原始审计行导出，见 docs/ADMIN-API.md 的 E1-i 第 39 条）。
      -->
      <a
        class="link button"
        :href="adminApi.auditExportUrl({ group: groupFilter || undefined })"
        title="导出所选范围的全部记录（人员只留首字符，不含下面的时间 / 对象 / 状态筛选）"
      >
        导出 CSV
      </a>
      <a
        v-if="session.isSuperAdmin"
        class="link button"
        :href="
          adminApi.auditExportUrl({ group: groupFilter || undefined, full: true })
        "
        title="含完整 openid，会记入审计；同样不含下面的筛选"
      >
        导出完整 CSV
      </a>
      <template #help>
        <p>
          导出的是所选群（或全部群）的全部记录，<b>不跟随下面的筛选条件</b>。
          普通导出里人员只留首字符；完整导出含 openid，只有平台超管能用，会记入审计。
        </p>
        <p>操作人和操作对象可以填 QQ号、#短码或完整 id；动作填英文名，例如 <code>data_delete</code>。</p>
      </template>
    </PageHead>

    <div class="filters">
      <span class="field">
        <label for="audit-actor">操作人</label>
        <input
          id="audit-actor"
          v-model="actorFilter"
          type="text"
          placeholder="QQ号或 #短码"
          @keyup.enter="search"
        />
      </span>
      <span class="field">
        <label for="audit-target">操作对象</label>
        <input
          id="audit-target"
          v-model="targetFilter"
          type="text"
          placeholder="QQ号或 #短码"
          @keyup.enter="search"
        />
      </span>
      <span class="field">
        <label for="audit-action">动作</label>
        <input
          id="audit-action"
          v-model="actionFilter"
          type="text"
          placeholder="如 data_delete"
          @keyup.enter="search"
        />
      </span>
      <span class="field">
        <label for="audit-from">从</label>
        <input id="audit-from" v-model="fromFilter" type="date" @change="search" />
      </span>
      <span class="field">
        <label for="audit-to">到</label>
        <input id="audit-to" v-model="toFilter" type="date" @change="search" />
      </span>
      <label class="checkbox">
        <input
          id="audit-rejected"
          v-model="rejectedOnly"
          type="checkbox"
          @change="search"
        />
        只看被拒
      </label>
      <button type="button" :disabled="loading" @click="search">查询</button>
      <span class="total">共 {{ total }} 条</span>
    </div>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="items.length === 0"
      empty-text="没有符合条件的审计记录。"
    />

    <div v-if="items.length > 0" class="table-wrap fold">
      <table class="table cards">
        <thead>
          <tr>
            <th>时间</th>
            <th>群</th>
            <th>操作人</th>
            <th>操作对象</th>
            <th>动作</th>
            <th>结果</th>
            <th>说明</th>
            <th class="end">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="record in items" :key="record.recordId">
            <td data-label="时间" class="nowrap">{{ formatDateTime(record.createdAt) }}</td>
            <td data-label="群">
              <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
              <EntityLabel
                :entity="record.group"
                :fallback="record.groupId"
                :details="false"
              />
            </td>
            <td data-label="操作人">
              <EntityLabel
                class="strong"
                :entity="record.actor"
                :fallback="record.actorId"
                :details="false"
              />
            </td>
            <td data-label="操作对象">
              <EntityLabel
                v-if="record.target"
                :entity="record.target"
                :fallback="record.targetUserId ?? '—'"
                :details="false"
              />
              <span v-else>—</span>
            </td>
            <td data-label="动作"><code>{{ record.action }}</code></td>
            <td data-label="结果"><StatusBadge kind="audit" :value="record.status" /></td>
            <!-- 说明列：空值给「—」，长文本按 `.reason` 换行，不撑破表格 -->
            <td data-label="说明" class="reason">{{ record.reason || "—" }}</td>
            <!-- 详情：完整官方 id 只在这里出现 -->
            <td class="ops">
              <div class="row-actions">
                <DetailFold class="audit-details" title="审计详情">
                  <template v-for="row in auditIdRows(record)" :key="row.label">
                    <dt>{{ row.label }}</dt>
                    <dd>
                      <span v-if="row.name">{{ row.name }} · </span>
                      <span class="mono">{{ row.value }}</span>
                    </dd>
                  </template>
                </DetailFold>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />
  </section>
</template>
