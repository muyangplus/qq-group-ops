<script setup lang="ts">
import { ref } from "vue";

import type { AdminApiPunishmentAction, AdminApiPunishmentItem } from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import PopMenu from "@/components/PopMenu.vue";
import RecordList from "@/components/RecordList.vue";
import RecordRow from "@/components/RecordRow.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { readableActions } from "@/lib/duration";
import { formatClock, formatDateTime, orDash } from "@/lib/format";
import { sourceText } from "@/lib/status";
import { useQueueStore } from "@/stores/queue";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";
import PunishActionDialog from "@/views/punishments/PunishActionDialog.vue";
import type { PunishTarget } from "@/views/punishments/punishAction";

/**
 * 一批处罚记录 + 每条能做的动作（处罚页与「查人」共用）。
 *
 * 展示口径：正文只出「群号 / QQ号 → 短码」，完整官方长码与执行结果收进每行的「详情」。
 * 每行只露出最常用的「解除处罚」，加重的动作收在「更多」里，不容易误点。
 */
defineProps<{
  items: AdminApiPunishmentItem[];
  /** 服务端给的失败原因（页面持有）。 */
  error: string;
}>();

const emit = defineEmits<{
  /** 打开了确认弹窗（页面据此清掉上一次的回执）。 */
  opened: [];
  done: [message: string];
  failed: [text: string];
}>();

const session = useSessionStore();
const queue = useQueueStore();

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
  emit("opened");
  target.value = { record, action, scope };
}

function onDone(message: string): void {
  // 撤销处罚会连带通过对应的申诉，角标跟着变
  void queue.refresh();
  target.value = null;
  emit("done", message);
}
</script>

<template>
  <RecordList
    v-slot="{ item: record }"
    :items="items"
    :key-of="(item) => item.recordId"
    :date-of="(item) => item.createdAt"
    label="处罚记录"
  >
    <RecordRow :user-id="record.userId" :person="record.target">
      <span>{{ orDash(readableActions(record.actions)) }}</span>
      <StatusBadge kind="punishment" :value="record.status" />
      <!-- 只出规则侧的说法；触发原文收进详情，避免正文被聊天记录撑爆 -->
      <template #text>{{ record.ruleReason || "没有写原因" }}</template>
      <template #meta>
        <span>群 <EntityLabel :entity="record.group" :fallback="record.groupId" :details="false" /></span>
        <span>
          <time :title="formatDateTime(record.createdAt)">{{ formatClock(record.createdAt) }}</time>，由
          <EntityLabel :entity="record.actor" :fallback="record.actorId" :details="false" />
        </span>
      </template>
      <!-- 每个动作都要二次确认，这里只负责把「能不能点」摆出来 -->
      <template #actions>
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
          <dd>{{ orDash(sourceText(record.source)) }}</dd>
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
      </template>
    </RecordRow>
  </RecordList>

  <PunishActionDialog
    :target="target"
    :error="error"
    @close="target = null"
    @done="onDone"
    @failed="(text) => emit('failed', text)"
  />
</template>
