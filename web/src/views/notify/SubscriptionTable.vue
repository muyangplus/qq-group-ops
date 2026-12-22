<script setup lang="ts">
import type { AdminApiNotifyTopic } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import ListPager from "@/components/ListPager.vue";
import type { SubscriptionList } from "@/views/notify/useSubscriptions";

/** 订阅关系（只读）：回答「我说了怎么没通知」的另一半。改筛选条件都回第 1 页重查。 */
const props = defineProps<{
  subscriptions: SubscriptionList;
  topics: AdminApiNotifyTopic[];
}>();

/** 筛选控件直接绑在列表状态上（同一个响应式对象，由通知页创建）。 */
const list = props.subscriptions;
</script>

<template>
  <h2 class="section-title">谁订阅了什么</h2>
  <p class="section-sub">
    「收不到」是订阅还在，但按现在的门槛不够格：多半是角色掉了，或者订了「全部群」却没绑 QQ 号。
  </p>

  <div class="filters">
    <span class="field">
      <label for="subs-topic">话题</label>
      <select id="subs-topic" v-model="list.topic" @change="list.load(1)">
        <option value="">全部</option>
        <option v-for="topic in topics" :key="topic.topic" :value="topic.topic">
          {{ topic.label }}
        </option>
      </select>
    </span>
    <label class="checkbox">
      <input
        id="subs-ineligible"
        v-model="list.ineligibleOnly"
        type="checkbox"
        @change="list.load(1)"
      />
      只看收不到的
    </label>
    <span class="total">共 {{ list.total }} 条</span>
  </div>

  <p v-if="list.error" class="error">{{ list.error }}</p>
  <p v-else-if="list.items.length === 0" class="panel placeholder">没有符合条件的订阅。</p>
  <div v-else class="table-wrap fold">
    <table id="notify-subscriptions" class="table cards">
      <thead>
        <tr>
          <th>成员</th>
          <th>话题</th>
          <th>订阅范围</th>
          <th>现在收得到吗</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in list.items"
          :key="`${row.topic}|${row.userId}|${row.scope}`"
        >
          <td data-label="成员"><EntityLabel avatar :entity="row.user" :fallback="row.userId" /></td>
          <td data-label="话题">{{ row.topicLabel }}</td>
          <td data-label="订阅范围">
            <template v-if="row.scope === 'all'">全部群（他担任审核员的群）</template>
            <EntityLabel
              v-else-if="row.group"
              :entity="row.group"
              :fallback="row.groupId ?? ''"
            />
            <span v-else>—</span>
          </td>
          <td data-label="现在收得到吗">
            <span v-if="row.eligible">可收到</span>
            <span v-else class="error">收不到：{{ row.reason }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <ListPager
    :page="list.page"
    :total-pages="Math.ceil(list.total / list.pageSize)"
    @goto="(page) => list.load(page)"
  />
</template>
