<script setup lang="ts">
import { onMounted, ref } from "vue";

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
 * 按状态汇总。状态下拉也**只用这里出现过的值**：投递状态是字符串（投递层定的），
 * 前端硬编码一份清单迟早和后端漂移。
 */
const counts = ref<AdminApiDeliveriesView["counts"]>([]);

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
  <section class="card">
    <h1>投递</h1>

    <p class="hint">
      用途：排查「我说了要通知，怎么没收到」——先看下面的状态汇总（失败多少），
      再按状态筛出降级 / 失败的那几条看说明。投递由机器人进程负责，后台只读。
    </p>

    <div class="toolbar">
      <span class="field">
        <label for="delivery-group">群</label>
        <GroupSelect
          id="delivery-group"
          v-model="groupFilter"
          :group-ids="groupIds"
          :empty-label="session.isSuperAdmin ? '（全部群）' : undefined"
          @change="search"
        />
      </span>
      <span class="field">
        <label for="delivery-status">状态</label>
        <select id="delivery-status" v-model="statusFilter" @change="search">
          <option value="">（全部）</option>
          <!-- 选项来自后端 counts：没出现过的状态不给，免得筛出空表 -->
          <option v-for="entry in counts" :key="entry.status" :value="entry.status">
            {{ statusText("delivery", entry.status).label }}
          </option>
        </select>
      </span>
      <button type="button" class="link" :disabled="loading" @click="load">
        刷新
      </button>
      <span class="hint">共 {{ total }} 条</span>
    </div>

    <!-- 汇总：一眼看出失败 / 降级多少，不用逐行数 -->
    <ul v-if="counts.length > 0" class="chips">
      <li v-for="entry in counts" :key="entry.status">
        <StatusBadge kind="delivery" :value="entry.status" />
        {{ entry.count }}
      </li>
    </ul>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="items.length === 0"
      empty-text="没有符合条件的投递记录。"
    />

    <div v-if="items.length > 0" class="table-wrap">
      <table class="table cards">
        <thead>
          <tr>
            <th>时间</th>
            <th>群</th>
            <th>收件人</th>
            <th>状态</th>
            <th>说明</th>
            <th>详情</th>
          </tr>
        </thead>
        <tbody>
          <!-- 一次通知可能给多个收件人各一条（`requestId` 会重复），所以 key 用「请求 id + 行号」 -->
          <tr
            v-for="(item, index) in items"
            :key="`${item.requestId}:${index}`"
          >
            <td data-label="时间" class="nowrap">{{ formatDateTime(item.createdAt) }}</td>
            <td data-label="群">
              <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
              <EntityLabel
                :entity="item.group"
                :fallback="item.groupId"
                :details="false"
              />
            </td>
            <td data-label="收件人">
              <EntityLabel
                :entity="item.recipient"
                :fallback="item.userId"
                :details="false"
              />
            </td>
            <td data-label="状态" class="nowrap"><StatusBadge kind="delivery" :value="item.status" /></td>
            <!-- 说明列：空值给「—」；降级 / 失败的原因（text_fallback / 错误信息）就在这里 -->
            <td data-label="说明" class="reason">{{ item.detail || "—" }}</td>
            <!-- 详情：请求 id 与完整 openid 只在这里出现 -->
            <td data-label="详情">
              <DetailFold>
                <dt>请求 ID</dt>
                <dd class="mono">{{ item.requestId }}</dd>
                <dt>收件人</dt>
                <dd class="mono">{{ item.userId }}</dd>
                <dt>群 ID</dt>
                <dd class="mono">{{ item.groupId }}</dd>
              </DetailFold>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />
  </section>
</template>
