<script setup lang="ts">
import { onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiPunishmentAction,
  type AdminApiPunishmentItem,
} from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ListPager from "@/components/ListPager.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import PopMenu from "@/components/PopMenu.vue";
import SegmentTabs from "@/components/SegmentTabs.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useGroupScope, useRequiredGroupFilter } from "@/composables/useGroupScope";
import { usePagedList } from "@/composables/usePagedList";
import { formatDateTime, orDash } from "@/lib/format";
import { useQueueStore } from "@/stores/queue";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";
import PunishActionDialog from "@/views/punishments/PunishActionDialog.vue";
import type { PunishTarget } from "@/views/punishments/punishAction";

/**
 * 处罚记录（列表只读 + 行内动作）。
 *
 * 口径与 `/punish list` 一致：平台超管 240 可以不选群看全量，
 * 其余人**必须选一个自己够审核员（120）的群**，否则服务端直接 400 / 403。
 *
 * 写操作（解除 / 改禁言 / 移出群 / 拉黑）与机器人里的 `/punish …` **完全同源**：
 * 同一个领域服务、同一套通知话术，成功后还会把该处罚下「待处理」的申诉判定为已通过。
 * 每个动作都先过 `PunishActionDialog` 二次确认；界面只按本群 120 禁用按钮，服务端仍会再判一次。
 *
 * 展示口径：正文只出「群号 / QQ号 → 短码」，完整官方长码与执行结果收进每行的「详情」。
 * 每行只露出最常用的「解除处罚」，加重的动作收在「更多」里，不容易误点。
 */
const session = useSessionStore();
const queue = useQueueStore();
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

onMounted(load);

/** 成功回执：动作结果 + 连带判定的申诉条数。 */
const notice = ref("");
/** 正在二次确认的动作（`null` = 没有弹窗）。 */
const target = ref<PunishTarget | null>(null);

/**
 * 界面的启用口径：本群审核员 120（平台超管按生效档折算，`isSuperAdmin` 只在画像缺群时兜底）。
 *
 * 这只是省下注定 403 的一次点击，真正的判定在服务端。
 */
function canPunish(groupId: string): boolean {
  return session.isSuperAdmin || session.levelIn(groupId) >= MODERATOR_LEVEL;
}

/** 按钮 `title`：先把「为什么点不了」说清，再说动作本身。 */
function actionTitle(record: AdminApiPunishmentItem, text: string): string {
  return canPunish(record.groupId) ? text : "需要本群审核员（120）";
}

function openAction(
  record: AdminApiPunishmentItem,
  action: AdminApiPunishmentAction,
  scope: "group" | "global" = "group",
): void {
  notice.value = "";
  target.value = { record, action, scope };
}

/** 动作成功：关弹窗、显示回执、按当前筛选与页码刷新。 */
async function onDone(message: string): Promise<void> {
  // 撤销处罚会连带通过对应的申诉，角标跟着变
  void queue.refresh();
  notice.value = message;
  error.value = "";
  target.value = null;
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
      <button type="button" class="link" :disabled="loading" @click="load">刷新</button>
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

    <div v-if="items.length > 0" class="table-wrap fold">
      <table class="table cards">
        <thead>
          <tr>
            <th>被处罚人</th>
            <th>处罚</th>
            <th>原因</th>
            <th>执行</th>
            <th class="end">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="record in items" :key="record.recordId">
            <td data-label="被处罚人">
              <!-- `EntityLabel` 的实体属性名叫 `entity`：Vue 3 把 `ref` 当保留属性，`:ref` 传不进去 -->
              <div>
                <EntityLabel
                  class="strong"
                  :entity="record.target"
                  :fallback="record.userId"
                  :details="false"
                />
                <div class="muted-text nowrap">
                  群 <EntityLabel :entity="record.group" :fallback="record.groupId" :details="false" />
                </div>
              </div>
            </td>
            <td data-label="处罚">
              <div class="punish">
                <span>{{ orDash(record.actions) }}</span>
                <StatusBadge kind="punishment" :value="record.status" />
              </div>
            </td>
            <!-- 原因列只出规则侧的说法；触发原文收进详情，避免正文被聊天记录撑爆 -->
            <td data-label="原因" class="reason">{{ orDash(record.ruleReason) }}</td>
            <td data-label="执行" class="nowrap">
              <div>
                {{ formatDateTime(record.createdAt) }}
                <div class="muted-text">
                  由 <EntityLabel :entity="record.actor" :fallback="record.actorId" :details="false" />
                </div>
              </div>
            </td>
            <!-- 每个动作都要二次确认，这里只负责把「能不能点」摆出来 -->
            <td class="ops">
              <div class="row-actions">
                <button
                  v-if="record.status !== 'released'"
                  type="button"
                  class="link"
                  :disabled="!canPunish(record.groupId)"
                  :title="actionTitle(record, '逐项撤销这项处罚（解除禁言 / 解除拉黑等）')"
                  @click="openAction(record, 'release')"
                >
                  解除处罚
                </button>
                <DetailFold title="处罚详情">
                  <dt>处罚短码</dt>
                  <dd class="mono">{{ record.code }}</dd>
                  <dt>执行结果</dt>
                  <dd>{{ orDash(record.detail) }}</dd>
                  <dt>来源</dt>
                  <dd>{{ orDash(record.source) }}</dd>
                  <!-- 后端没保留原文时是空串：明确写出来，免得看着像前端丢了数据 -->
                  <dt>触发原文</dt>
                  <dd>{{ record.messageExcerpt || "未保留原文" }}</dd>
                  <dt>记录 ID</dt>
                  <dd class="mono">{{ record.recordId }}</dd>
                  <dt>被处罚人 ID</dt>
                  <dd class="mono">{{ record.userId }}</dd>
                </DetailFold>
                <PopMenu>
                  <button
                    type="button"
                    :disabled="!canPunish(record.groupId)"
                    :title="actionTitle(record, '改禁言时长（0 = 解除禁言）')"
                    @click="openAction(record, 'mute')"
                  >
                    改禁言时长
                  </button>
                  <button
                    type="button"
                    class="danger"
                    :disabled="!canPunish(record.groupId)"
                    :title="actionTitle(record, '移出群（不可逆）')"
                    @click="openAction(record, 'kick')"
                  >
                    移出群
                  </button>
                  <button
                    type="button"
                    class="danger"
                    :disabled="!canPunish(record.groupId)"
                    :title="actionTitle(record, '拉黑（默认同时把人移出本群，不可逆）')"
                    @click="openAction(record, 'blacklist', 'group')"
                  >
                    拉黑
                  </button>
                  <!-- 全局拉黑要平台超管 240：非超管连按钮都不出现（服务端仍会 403） -->
                  <button
                    v-if="session.isSuperAdmin"
                    type="button"
                    class="danger"
                    :disabled="!canPunish(record.groupId)"
                    :title="actionTitle(record, '全局拉黑（所有已绑定群，不可逆）')"
                    @click="openAction(record, 'blacklist', 'global')"
                  >
                    拉黑（全局）
                  </button>
                </PopMenu>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <ListPager :page="page" :total-pages="totalPages" @goto="goto" />

    <PunishActionDialog
      :target="target"
      :error="error"
      @close="target = null"
      @done="onDone"
      @failed="(text) => (error = text)"
    />
  </section>
</template>

<style scoped>
.punish {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
}
</style>
