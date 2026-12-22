<script setup lang="ts">
import { computed } from "vue";

import type { AdminApiHealthView, AdminApiTasksView } from "@/api/admin";
import AppIcon from "@/components/AppIcon.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import { formatDateTime, formatUptime } from "@/lib/format";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";
import DashBlock from "@/views/dashboard/DashBlock.vue";

/** 工作台的次要信息：机器人运行得怎么样（只给平台超管）、自己有哪些权限。 */
const props = defineProps<{
  health: AdminApiHealthView | null;
  tasks: AdminApiTasksView | null;
  error: string;
}>();

const session = useSessionStore();
const groups = computed(() => session.identity?.permissions?.groups ?? []);

/** 平台上需要人看一眼的事；空 = 一切正常。 */
const platformIssues = computed((): string[] => {
  const view = props.health;
  if (!view) {
    return [];
  }
  const down = view.modules.filter((module) => module.state === "degraded");
  const deploy = props.tasks?.deploy;
  return [
    ...down.map((module) => `「${module.label}」已降级：${module.error ?? "原因未知"}`),
    view.queue.failures > 0 ? `写队列有 ${view.queue.failures} 条失败` : "",
    view.database.migrationIssues.length > 0
      ? `数据库迁移有 ${view.database.migrationIssues.length} 个问题`
      : "",
    deploy
      ? `v${deploy.targetVersion} 已就绪，计划 ${formatDateTime(deploy.deadlineAt)} 重启生效`
      : "",
  ].filter((text) => text.length > 0);
});

function levelName(level: number): string {
  if (level >= 140) {
    return "本群超管";
  }
  if (level >= 130) {
    return "群管理员";
  }
  return level >= MODERATOR_LEVEL ? "审核员" : "成员";
}
</script>

<template>
  <div>
    <DashBlock
      v-if="session.isSuperAdmin"
      title="机器人运行"
      to="status"
      link="查看详情"
      :error="error"
      :loading="health === null"
    >
      <template v-if="health">
        <p>
          v{{ health.process.runningVersion }}，已连续运行
          {{ formatUptime(health.process.uptimeMs) }}。
        </p>
        <p v-if="platformIssues.length === 0" class="hint">各模块正常。</p>
        <ul v-else class="mt-2 grid gap-1.5">
          <li v-for="issue in platformIssues" :key="issue" class="flex gap-2">
            <AppIcon name="warning" class="warning mt-0.5" />
            <span class="min-w-0 [overflow-wrap:anywhere]">{{ issue }}</span>
          </li>
        </ul>
      </template>
    </DashBlock>

    <DashBlock title="我的权限">
      <dl class="facts pt-1">
        <dt>账号</dt>
        <dd>
          <!-- 展示口径（E2-f）：正文出 QQ号 / 短码，完整 openid 收进「详情」 -->
          <EntityLabel
            :entity="session.identity?.user"
            :fallback="session.identity?.userId ?? '（未登录）'"
          />
        </dd>
        <template v-if="session.platformLevel">
          <dt>平台</dt>
          <dd>{{ session.isSuperAdmin ? "平台超管" : "平台角色" }}（{{ session.platformLevel }}）</dd>
        </template>
        <dt>群</dt>
        <dd>
          <span v-if="groups.length === 0" class="hint">没有任何群的管理权限</span>
          <ul v-else class="groups grid gap-1">
            <li v-for="group in groups" :key="group.groupId" class="flex flex-wrap gap-x-2.5">
              <EntityLabel :entity="group.group" :fallback="group.groupId" />
              <span class="hint">{{ levelName(group.level) }}（{{ group.level }}）</span>
            </li>
          </ul>
        </dd>
      </dl>
    </DashBlock>
  </div>
</template>
