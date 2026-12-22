<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiDeliveriesView,
  type AdminApiDeliveryItem,
} from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope, useRequiredGroupFilter } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { formatDateTime } from "@/lib/format";
import { statusText } from "@/lib/status";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 通知投递记录（只读）。
 *
 * 用途就一句话：排查「我说了要通知，怎么没收到」——
 * 所以先把状态汇总摆在最上面（失败多少一眼可见），再按状态过滤看具体哪几条降级了。
 *
 * 门槛与处罚 / 申诉一致：超管 240 不选群看全量，其余人必须选本群审核员（120）的群。
 */
const session = useSessionStore();
const { groupIds } = useGroupScope();
const { groupFilter, ensureGroup } = useRequiredGroupFilter(
  MODERATOR_LEVEL,
  "你在任何群里都没有审核员（120）权限，看不到投递记录。",
);
const statusFilter = ref("");
/**
 * 按状态汇总。状态筛选也**只用这里出现过的值**：投递状态是字符串（投递层定的），
 * 前端硬编码一份清单迟早和后端漂移。
 */
const counts = ref<AdminApiDeliveriesView["counts"]>([]);
const statusOptions = computed(() => [
  { value: "", label: "全部" },
  // 条数直接写进名字里：失败多少不用逐行数
  ...counts.value.map((entry) => ({
    value: entry.status,
    label: `${statusText("delivery", entry.status).label} ${entry.count}`,
  })),
]);

const { items, total, page, totalPages, loading, error, load, search, goto } =
  usePagedList<AdminApiDeliveryItem>({
    pageSize: 30,
    guard: ensureGroup,
    fetch: async (paging) => {
      const result = await adminApi.deliveries({
        ...paging,
        group: groupFilter.value || undefined,
        status: statusFilter.value || undefined,
      });
      counts.value = result.counts;
      return result;
    },
  });

onMounted(load);
</script>

<template>
  <section>
    <PageHead title="投递记录" sub="机器人发出的每条通知有没有送到。有人说没收到，来这里查。">
      <GroupSelect
        id="delivery-group"
        v-model="groupFilter"
        :group-ids="groupIds"
        :empty-label="session.isSuperAdmin ? '全部群' : undefined"
        @change="search"
      />
      <button type="button" class="link" :disabled="loading" @click="load">刷新</button>
    </PageHead>

    <div class="filters">
      <SegmentTabs
        v-model="statusFilter"
        label="状态"
        :options="statusOptions"
        @change="search"
      />
      <span class="total">共 {{ total }} 条</span>
    </div>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="items.length === 0"
      empty-text="没有符合条件的投递记录。"
    />

    <div v-if="items.length > 0" class="table-wrap fold">
      <table class="table cards">
        <thead>
          <tr>
            <th>收件人</th>
            <th>状态</th>
            <th>说明</th>
            <th>群</th>
            <th>时间</th>
            <th class="end">操作</th>
          </tr>
        </thead>
        <tbody>
          <!-- 一次通知可能给多个收件人各一条（`requestId` 会重复），所以 key 用「请求 id + 行号」 -->
          <tr v-for="(item, index) in items" :key="`${item.requestId}:${index}`">
            <td data-label="收件人">
              <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
              <EntityLabel
                class="strong"
                :entity="item.recipient"
                :fallback="item.userId"
                :details="false"
              />
            </td>
            <td data-label="状态" class="nowrap">
              <StatusBadge kind="delivery" :value="item.status" />
            </td>
            <!-- 降级 / 失败的原因就在说明里 -->
            <td data-label="说明" class="reason">{{ item.detail || "—" }}</td>
            <td data-label="群">
              <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" />
            </td>
            <td data-label="时间" class="nowrap">{{ formatDateTime(item.createdAt) }}</td>
            <!-- 详情：请求 id 与完整 openid 只在这里出现 -->
            <td class="ops">
              <div class="row-actions">
                <DetailFold title="投递详情">
                  <dt>收件人 ID</dt>
                  <dd class="mono">{{ item.userId }}</dd>
                  <dt>群 ID</dt>
                  <dd class="mono">{{ item.groupId }}</dd>
                  <dt>请求 ID</dt>
                  <dd class="mono">{{ item.requestId }}</dd>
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
