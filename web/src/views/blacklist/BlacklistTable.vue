<script setup lang="ts">
import type { AdminApiBlacklistEntry } from "@/api/admin";
import DetailFold from "@/components/DetailFold.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import { formatDateTime, orDash } from "@/lib/format";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/** 黑名单表：本群与全局共用；「详情」与解除门槛按条目自己的 `scope` 区分。 */
defineProps<{ entries: AdminApiBlacklistEntry[] }>();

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
  <div class="table-wrap">
    <table class="table cards">
      <thead>
        <tr>
          <th>加入时间</th>
          <th>被拉黑人</th>
          <th>原因</th>
          <th>加入者</th>
          <th>来源</th>
          <th>详情</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="entry in entries" :key="`${entry.groupId}:${entry.userId}`">
          <td data-label="加入时间" class="nowrap">{{ formatDateTime(entry.createdAt) }}</td>
          <td data-label="被拉黑人">
            <EntityLabel :entity="entry.user" :fallback="entry.userId" :details="false" />
          </td>
          <td data-label="原因" class="reason">{{ orDash(entry.reason) }}</td>
          <td data-label="加入者">
            <EntityLabel :entity="entry.actor" :fallback="entry.actorId" :details="false" />
          </td>
          <td data-label="来源" class="nowrap"><code>{{ orDash(entry.source) }}</code></td>
          <!-- 详情：完整官方长码只在这里出现 -->
          <td data-label="详情">
            <DetailFold v-if="entry.scope === 'global'">
              <dt>范围</dt>
              <dd>全局（所有已绑定群）</dd>
              <dt>被拉黑人</dt>
              <dd class="mono">{{ entry.userId }}</dd>
              <dt>加入者</dt>
              <dd class="mono">{{ entry.actorId }}</dd>
            </DetailFold>
            <DetailFold v-else>
              <dt>范围</dt>
              <dd>本群 · {{ session.groupLabelIn(entry.groupId) }}</dd>
              <dt>被拉黑人</dt>
              <dd class="mono">{{ entry.userId }}</dd>
              <dt>群 ID</dt>
              <dd class="mono">{{ entry.groupId }}</dd>
              <dt>加入者</dt>
              <dd class="mono">{{ entry.actorId }}</dd>
              <dt>条目 ID</dt>
              <dd class="mono">{{ entry.scope }}:{{ entry.userId }}</dd>
            </DetailFold>
          </td>
          <td data-label="操作">
            <div v-if="entry.scope === 'group'" class="row-actions">
              <button
                type="button"
                :disabled="!canModerate(entry.groupId)"
                :title="
                  canModerate(entry.groupId) ? '解除本群黑名单' : '需要本群审核员（120）'
                "
                @click="emit('remove', entry)"
              >
                解除
              </button>
            </div>
            <!-- 全局那组本来就只对平台超管可见，这里再判一次，避免靠后端裁剪当权限开关 -->
            <div v-else-if="session.isSuperAdmin" class="row-actions">
              <button type="button" title="解除全局拦截" @click="emit('remove', entry)">
                解除
              </button>
            </div>
            <span v-else>—</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
