<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { adminApi, type AdminApiAuditRecord } from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import PersonLink from "@/components/PersonLink.vue";
import RecordList from "@/components/RecordList.vue";
import RecordRow from "@/components/RecordRow.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope, useRequiredGroupFilter } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { useQuerySync } from "@/composables/useQuerySync";
import { AUDIT_ACTION_OPTIONS, auditActionText } from "@/lib/auditAction";
import { entityLabel, isEmptyGroupRef } from "@/lib/entity";
import { formatClock, formatDateTime } from "@/lib/format";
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
  "当前账号在所有群中均无审核员（120）权限，无法查看审计记录。",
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

/** 输入框边打边变，写进地址的是上一次真正查过的。 */
const searched = { actor: ref(""), target: ref("") };
const rejected = computed({
  get: () => (rejectedOnly.value ? "1" : ""),
  set: (value) => (rejectedOnly.value = value === "1"),
});
useQuerySync(
  {
    group: groupFilter,
    actor: searched.actor,
    target: searched.target,
    action: actionFilter,
    from: fromFilter,
    to: toFilter,
    rejected,
    page,
  },
  { reload: applySearched, allowed: { group: groupIds.value } },
);

/** 地址里带着操作人或对象（例如从「查人」过来）：填进输入框再查。 */
function applySearched(): Promise<void> {
  actorFilter.value = searched.actor.value;
  targetFilter.value = searched.target.value;
  return load();
}

function submit(): Promise<void> {
  searched.actor.value = actorFilter.value.trim();
  searched.target.value = targetFilter.value.trim();
  return search();
}

onMounted(applySearched);

/** 正常完成的状态：不用在每条上重复写。 */
const SETTLED = new Set(["executed", "approved"]);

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
    <PageHead title="审计" sub="记录操作人、时间、操作内容和结果。">
      <GroupSelect
        id="audit-group"
        v-model="groupFilter"
        :group-ids="groupIds"
        :empty-label="needsGroup ? undefined : '全部群'"
        @change="submit"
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
        title="导出所选范围的全部记录（人员仅保留首字符，不应用下方的时间、对象和状态筛选）"
      >
        导出 CSV
      </a>
      <a
        v-if="session.isSuperAdmin"
        class="link button"
        :href="
          adminApi.auditExportUrl({ group: groupFilter || undefined, full: true })
        "
        title="包含完整 openid，会记入审计；同样不应用下方的筛选"
      >
        导出完整 CSV
      </a>
      <template #help>
        <p>
          导出的是所选群（或全部群）的全部记录，<b>不应用下方的筛选条件</b>。
          普通导出中人员仅保留首字符；完整导出包含 openid，仅全局超管可用，并会记入审计。
        </p>
        <p>操作人和操作对象可以填 QQ号、#短码或完整 id，填写后按回车或点击「查询」。标有「（后台）」的为管理后台中的操作，其余为机器人中的操作。</p>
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
          @keyup.enter="submit"
        />
      </span>
      <span class="field">
        <label for="audit-target">操作对象</label>
        <input
          id="audit-target"
          v-model="targetFilter"
          type="text"
          placeholder="QQ号或 #短码"
          @keyup.enter="submit"
        />
      </span>
      <span class="field">
        <label for="audit-action">动作</label>
        <select id="audit-action" v-model="actionFilter" @change="submit">
          <option value="">全部</option>
          <optgroup v-for="group in AUDIT_ACTION_OPTIONS" :key="group.title" :label="group.title">
            <option v-for="option in group.options" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </optgroup>
        </select>
      </span>
      <span class="field">
        <label for="audit-from">从</label>
        <input id="audit-from" v-model="fromFilter" type="date" @change="submit" />
      </span>
      <span class="field">
        <label for="audit-to">到</label>
        <input id="audit-to" v-model="toFilter" type="date" @change="submit" />
      </span>
      <label class="checkbox">
        <input
          id="audit-rejected"
          v-model="rejectedOnly"
          type="checkbox"
          @change="submit"
        />
        仅显示被拒绝
      </label>
      <button type="button" :disabled="loading" @click="submit">查询</button>
      <span class="total">共 {{ total }} 条</span>
    </div>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="items.length === 0"
      empty-text="没有符合条件的审计记录。"
    />

    <RecordList
      v-if="items.length > 0"
      v-slot="{ item: record }"
      :items="items"
      :key-of="(item) => item.recordId"
      :date-of="(item) => item.createdAt"
      label="审计记录"
      compact
    >
      <RecordRow :link="false" :user-id="record.actorId" :person="record.actor">
        <span :title="record.action">{{ auditActionText(record.action) }}</span>
        <PersonLink v-if="record.target && record.targetUserId" :user-id="record.targetUserId">
          <EntityLabel
            class="font-bold"
            :entity="record.target"
            :fallback="record.targetUserId"
            :details="false"
          />
        </PersonLink>
        <!-- 绝大多数都是「已执行」，不写；没成功的才标出来 -->
        <StatusBadge v-if="!SETTLED.has(record.status)" kind="audit" :value="record.status" />
        <template v-if="record.reason" #text>{{ record.reason }}</template>
        <template #meta>
          <span v-if="isEmptyGroupRef(record.group)">平台全局</span>
          <span v-else>
            群 <EntityLabel :entity="record.group" :fallback="record.groupId" :details="false" />
          </span>
          <time :title="formatDateTime(record.createdAt)">{{ formatClock(record.createdAt) }}</time>
        </template>
        <!-- 详情：完整官方 id 只在这里出现 -->
        <template #actions>
          <DetailFold class="audit-details" title="审计详情">
            <template v-for="row in auditIdRows(record)" :key="row.label">
              <dt>{{ row.label }}</dt>
              <dd>
                <span v-if="row.name">{{ row.name }} · </span>
                <span class="mono">{{ row.value }}</span>
              </dd>
            </template>
          </DetailFold>
        </template>
      </RecordRow>
    </RecordList>

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />
  </section>
</template>

<style scoped>
/* 筛选项多，收窄一点，常见的笔记本宽度下排得进一行 */
@media (min-width: 861px) {
  .filters input:not([type="checkbox"]) {
    width: 142px;
  }

  .filters select {
    width: 170px;
  }
}
</style>
