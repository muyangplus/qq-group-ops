<script setup lang="ts">
import { onMounted, ref } from "vue";

import { adminApi, type AdminApiPunishmentItem } from "@/api/admin";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import { useGroupScope, useRequiredGroupFilter } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { useQuerySync } from "@/composables/useQuerySync";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";
import PunishmentList from "@/views/punishments/PunishmentList.vue";

/**
 * 处罚记录（列表只读 + 行内动作）。
 *
 * 口径与 `/punish list` 一致：平台超管 240 可以不选群看全量，
 * 其余人**必须选一个自己够审核员（120）的群**，否则服务端直接 400 / 403。
 *
 * 写操作（解除 / 改禁言 / 移出群 / 拉黑）与机器人里的 `/punish …` **完全同源**：
 * 同一个领域服务、同一套通知话术，成功后还会把该处罚下「待处理」的申诉判定为已通过。
 * 每个动作都先过二次确认；界面只按本群 120 禁用按钮，服务端仍会再判一次。
 * 列表与动作在 `PunishmentList`（「查人」也用它）。
 */
const session = useSessionStore();
const { groupIds } = useGroupScope();
const { groupFilter, ensureGroup } = useRequiredGroupFilter(
  MODERATOR_LEVEL,
  "你在任何群里都没有审核员（120）权限，看不到处罚记录。",
);
const STATUS_OPTIONS = [
  { value: "", label: "全部" },
  { value: "active", label: "生效中" },
  { value: "released", label: "已解除" },
];
const statusFilter = ref("");

const { items, total, page, totalPages, loading, error, load, search, goto } =
  usePagedList<AdminApiPunishmentItem>({
    pageSize: 30,
    guard: ensureGroup,
    fetch: (paging) =>
      adminApi.punishments({
        ...paging,
        group: groupFilter.value || undefined,
        status: statusFilter.value || undefined,
      }),
  });

useQuerySync(
  { group: groupFilter, status: statusFilter, page },
  { reload: load, allowed: { group: groupIds.value } },
);
onMounted(load);

/** 成功回执：动作结果 + 连带判定的申诉条数。 */
const notice = ref("");
/** 动作成功：显示回执、按当前筛选与页码刷新。 */
async function onDone(message: string): Promise<void> {
  notice.value = message;
  error.value = "";
  await load();
}
</script>

<template>
  <section>
    <PageHead title="处罚" sub="谁在什么时候因为什么被处罚，按时间倒序；可以解除、改时长或加重。">
      <GroupSelect
        id="punish-group"
        v-model="groupFilter"
        :group-ids="groupIds"
        :empty-label="session.isSuperAdmin ? '全部群' : undefined"
        @change="search"
      />
      <RefreshButton :busy="loading" @click="load" />
      <template #help>
        <p>处罚按群记录。解除后记录仍保留，状态变成「已解除」。</p>
        <p>
          这里的动作和在机器人里发 <code>/punish …</code> 效果一样，当事人收到的通知也一样；
          成功后，这条处罚下「待处理」的申诉会一并判为已通过。
        </p>
      </template>
    </PageHead>

    <div class="filters">
      <SegmentTabs
        v-model="statusFilter"
        label="状态"
        :options="STATUS_OPTIONS"
        @change="search"
      />
      <span class="total">共 {{ total }} 条</span>
    </div>

    <PageFeedback
      :error="error"
      :notice="notice"
      :loading="loading"
      :empty="items.length === 0"
      empty-text="没有符合条件的处罚记录。"
    />

    <PunishmentList
      v-if="items.length > 0"
      :items="items"
      :error="error"
      @opened="notice = ''"
      @done="onDone"
      @failed="(text) => (error = text)"
    />

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />
  </section>
</template>
