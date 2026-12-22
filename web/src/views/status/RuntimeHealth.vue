<script setup lang="ts">
import type { AdminApiHealthView } from "@/api/admin";
import { formatBytes, formatDateTime } from "@/lib/format";
import DeployRollback from "@/views/status/DeployRollback.vue";
import ModuleHealth from "@/views/status/ModuleHealth.vue";

/** 运维只读（`GET /api/health`）：把 `/status proc` 的内容搬进来（进程 / 写队列 / 模块健康 / 恢复现场）。 */
defineProps<{
  health: AdminApiHealthView;
  /** 数据库位置（来自 `GET /api/status`）。 */
  database: string;
  /** 模块重试后刷新：模块状态与周期任务的「降级跳过」会一起变。 */
  refreshRuntime: () => Promise<void>;
  /** 回滚后刷新健康表（部署状态会变）。 */
  refreshHealth: () => Promise<void>;
}>();
</script>

<template>
  <ModuleHealth :modules="health.modules" :refresh="refreshRuntime" />

  <div class="columns even">
    <section class="panel pad">
      <h2 class="panel-title">进程</h2>
      <dl class="facts">
        <dt>运行版本</dt>
        <dd>
          v{{ health.process.runningVersion }}
          <!-- 磁盘版本更新但还没重启时，这两个值会不一样 —— 正是「有新版待重启」的信号 -->
          <span
            v-if="health.process.diskVersion !== health.process.runningVersion"
            class="badge warning"
          >
            v{{ health.process.diskVersion }} 已就绪，重启后生效
          </span>
        </dd>
        <dt>启动时间</dt>
        <dd>{{ formatDateTime(health.process.startedAt) }}</dd>
        <dt>内存</dt>
        <dd>
          {{ formatBytes(health.process.rss) }}
          <span class="hint">
            堆 {{ formatBytes(health.process.heapUsed) }} / {{ formatBytes(health.process.heapTotal) }}
          </span>
        </dd>
        <dt>环境</dt>
        <dd>
          Node {{ health.process.node }}，{{ health.process.platform }}/{{ health.process.arch }}，进程号
          {{ health.process.pid }}，模式 {{ health.process.mode }}
        </dd>
        <dt>数据库</dt>
        <dd>
          {{ health.database.driver }}
          <span v-if="database" class="hint mono">{{ database }}</span>
        </dd>
        <dt>待写入</dt>
        <dd>
          {{ health.queue.pending }} 条<template v-if="health.queue.failures > 0">，<span class="error">失败 {{ health.queue.failures }} 条</span></template>
          <div v-if="health.queue.lastError" class="error">
            最近一次：{{ health.queue.lastError }}
          </div>
        </dd>
        <dt>通知</dt>
        <dd>
          {{ health.notify.subscribers }} 人订阅，{{ health.notify.deliveries }} 条投递记录
        </dd>
      </dl>
    </section>

    <section class="panel pad">
      <DeployRollback :deploy="health.deploy" :refresh="refreshHealth" />
      <h2 class="panel-title recovery">出过的问题</h2>
      <dl class="facts">
        <dt>上次重启失败</dt>
        <dd>
          <span v-if="health.restart.failure" class="error">
            {{ health.restart.failure.reason }}（{{ formatDateTime(health.restart.failure.at) }}）
          </span>
          <template v-else>没有</template>
        </dd>
        <dt>上次自动回滚</dt>
        <dd>
          <template v-if="health.restart.rollback">
            {{ health.restart.rollback.reason }}（{{ formatDateTime(health.restart.rollback.at) }}）
          </template>
          <template v-else>没有</template>
        </dd>
        <template v-if="health.restart.brokenBuild">
          <dt>坏掉的版本</dt>
          <dd>
            <span class="badge warning">留在 data/dist-broken，可以查原因</span>
          </dd>
        </template>
      </dl>
    </section>
  </div>
</template>

<style scoped>
.recovery {
  margin-top: 18px;
}

.even {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  margin-top: 14px;
}
</style>
