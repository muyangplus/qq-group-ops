<script setup lang="ts">
import type { AdminApiNotifyTopic } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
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
  <h2 class="section-title">订阅关系（只读）</h2>
  <p class="hint">
    订阅是每个人的偏好，后台<b>只看不改</b>（改仍在机器人里用 <code>/notify</code>）。
    状态「收不到」= 订阅还在，但按<b>现在的门槛</b>他不够格（角色掉了，或活动通知订「全部群」
    却没绑 QQ 号）—— 推送会跳过这些人，这正是「说好要通知我怎么没收到」最常见的原因。
  </p>

  <div class="toolbar">
    <label>
      话题
      <select id="subs-topic" v-model="list.topic" @change="list.load(1)">
        <option value="">全部</option>
        <option v-for="topic in topics" :key="topic.topic" :value="topic.topic">
          {{ topic.label }}
        </option>
      </select>
    </label>
    <label class="checkbox">
      <input
        id="subs-ineligible"
        v-model="list.ineligibleOnly"
        type="checkbox"
        @change="list.load(1)"
      />
      只看收不到的
    </label>
    <span v-if="list.total > 0" class="hint">共 {{ list.total }} 行</span>
  </div>

  <p v-if="list.error" class="error">{{ list.error }}</p>
  <p v-else-if="list.items.length === 0" class="placeholder">没有符合条件的订阅行。</p>
  <div v-else class="table-wrap">
    <table id="notify-subscriptions" class="table cards">
      <thead>
        <tr>
          <th>成员</th>
          <th>话题</th>
          <th>订阅范围</th>
          <th>当前状态</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in list.items"
          :key="`${row.topic}|${row.userId}|${row.scope}`"
        >
          <td data-label="成员"><EntityLabel :entity="row.user" :fallback="row.userId" /></td>
          <td data-label="话题">{{ row.topicLabel }}</td>
          <td data-label="订阅范围">
            <template v-if="row.scope === 'all'">
              全部群（他担任审核员的群）
            </template>
            <EntityLabel
              v-else-if="row.group"
              :entity="row.group"
              :fallback="row.groupId ?? ''"
            />
            <span v-else class="hint">—</span>
          </td>
          <td data-label="当前状态">
            <span v-if="row.eligible">可收到</span>
            <span v-else class="error">收不到：{{ row.reason }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <div v-if="list.total > list.pageSize" class="toolbar">
    <button
      type="button"
      class="link"
      :disabled="list.page <= 1"
      @click="list.load(list.page - 1)"
    >
      上一页
    </button>
    <span class="hint">第 {{ list.page }} 页</span>
    <button
      type="button"
      class="link"
      :disabled="list.page * list.pageSize >= list.total"
      @click="list.load(list.page + 1)"
    >
      下一页
    </button>
  </div>
</template>
