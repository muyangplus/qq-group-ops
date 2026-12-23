<script setup lang="ts">
import type { AdminApiBlacklistEntry } from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import RecordList from "@/components/RecordList.vue";
import RecordRow from "@/components/RecordRow.vue";
import { expiryText } from "@/lib/expiry";
import { formatAgo, formatDateTime, orDash } from "@/lib/format";
import { sourceText } from "@/lib/status";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/** 黑名单：本群与全局共用；「详情」与解除门槛按条目自己的 `scope` 区分。 */
defineProps<{
  entries: AdminApiBlacklistEntry[];
  /** 几个群混在一起时，标出每条管哪个群。 */
  showScope?: boolean;
}>();

const emit = defineEmits<{ remove: [entry: AdminApiBlacklistEntry] }>();

const session = useSessionStore();

/**
 * 界面的启用口径：本群审核员 120（平台超管按生效档折算，`isSuperAdmin` 再兜一层）。
 * 服务端仍会再判一次权限（不满足 403）。
 */
function canModerate(groupId: string): boolean {
  return session.isSuperAdmin || session.levelIn(groupId) >= MODERATOR_LEVEL;
}
</script>

<template>
  <RecordList
    v-slot="{ item: entry }"
    :items="entries"
    :key-of="(item) => `${item.groupId}:${item.userId}`"
    label="黑名单"
  >
    <RecordRow :user-id="entry.userId" :person="entry.user">
      <template #text>{{ entry.reason || "没有写原因" }}</template>
      <template #meta>
        <span v-if="showScope">
          {{ entry.scope === "global" ? "所有群" : `群 ${session.groupLabelIn(entry.groupId)}` }}
        </span>
        <time :title="formatDateTime(entry.createdAt)">{{ formatAgo(entry.createdAt) }}加入</time>
        <span>{{ expiryText(entry.expiresAt) || "永久" }}</span>
        <span>由 <EntityLabel :entity="entry.actor" :fallback="entry.actorId" :details="false" /></span>
      </template>
      <template #actions>
        <!-- 全局那组本来就只对平台超管可见，这里再判一次，避免靠后端裁剪当权限开关 -->
        <button
          v-if="entry.scope === 'group' || session.isSuperAdmin"
          type="button"
          class="link"
          :disabled="entry.scope === 'group' && !canModerate(entry.groupId)"
          :title="
            entry.scope === 'global' || canModerate(entry.groupId)
              ? ''
              : '需要本群审核员（120）'
          "
          @click="emit('remove', entry)"
        >
          解除
        </button>
        <!-- 详情：完整官方长码只在这里出现 -->
        <DetailFold title="黑名单详情">
          <dt>范围</dt>
          <dd>
            {{
              entry.scope === "global"
                ? "所有已绑定群"
                : `群 ${session.groupLabelIn(entry.groupId)}`
            }}
          </dd>
          <dt>来源</dt>
          <dd>{{ orDash(sourceText(entry.source)) }}</dd>
          <dt>被拉黑人 ID</dt>
          <dd class="mono">{{ entry.userId }}</dd>
          <dt>加入者 ID</dt>
          <dd class="mono">{{ entry.actorId }}</dd>
          <template v-if="entry.scope === 'group'">
            <dt>群 ID</dt>
            <dd class="mono">{{ entry.groupId }}</dd>
          </template>
        </DetailFold>
      </template>
    </RecordRow>
  </RecordList>
</template>
