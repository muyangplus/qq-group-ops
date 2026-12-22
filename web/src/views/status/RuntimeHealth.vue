<script setup lang="ts">
import type { AdminApiHealthView } from "@/api/admin";
import { formatBytes, formatDateTime, formatUptime } from "@/lib/format";
import DeployRollback from "@/views/status/DeployRollback.vue";
import ModuleHealth from "@/views/status/ModuleHealth.vue";

/** 运维只读（`GET /api/health`）：把 `/status proc` 的内容搬进来（进程 / 写队列 / 模块健康 / 恢复现场）。 */
defineProps<{
  health: AdminApiHealthView;
  /** 模块重试后刷新：模块状态与周期任务的「降级跳过」会一起变。 */
  refreshRuntime: () => Promise<void>;
  /** 回滚后刷新健康表（部署状态会变）。 */
  refreshHealth: () => Promise<void>;
}>();
</script>

<template>
  <h2 class="section-title">运维与恢复现场</h2>

  <dl class="facts">
    <dt>运行版本</dt>
    <dd>
      <code>v{{ health.process.runningVersion }}</code>
      <!-- 磁盘版本更新但还没重启时，这两个值会不一样 —— 正是「有新版待重启」的信号 -->
      <span v-if="health.process.diskVersion !== health.process.runningVersion">
        <span class="badge warning">磁盘已是 v{{ health.process.diskVersion }}（待重启生效）</span>
      </span>
    </dd>
    <dt>已运行</dt>
    <dd>
      {{ formatUptime(health.process.uptimeMs) }} · 启动于
      {{ formatDateTime(health.process.startedAt) }}
    </dd>
    <dt>运行环境</dt>
    <dd>
      <code>{{ health.process.node }}</code> ·
      {{ health.process.platform }}/{{ health.process.arch }} · pid
      {{ health.process.pid }} · 模式 <code>{{ health.process.mode }}</code>
    </dd>
    <dt>内存</dt>
    <dd>
      {{ formatBytes(health.process.rss) }}（堆
      {{ formatBytes(health.process.heapUsed) }} /
      {{ formatBytes(health.process.heapTotal) }}）
    </dd>
    <dt>写队列</dt>
    <dd>
      {{ health.queue.pending }} 条待写 · {{ health.queue.failures }} 条失败
      <span v-if="health.queue.lastError" class="error">
        · 最近错误：{{ health.queue.lastError }}
      </span>
    </dd>
    <dt>数据库</dt>
    <dd><code>{{ health.database.driver }}</code></dd>
    <dt>通知</dt>
    <dd>
      订阅 {{ health.notify.subscribers }} 人 · 投递记录
      {{ health.notify.deliveries }} 条
    </dd>
  </dl>

  <ModuleHealth :modules="health.modules" :refresh="refreshRuntime" />

  <DeployRollback :deploy="health.deploy" :refresh="refreshHealth" />

  <h3 class="sub-title">恢复现场</h3>
  <dl class="facts">
    <dt>最近重启失败</dt>
    <dd>
      <span v-if="health.restart.failure" class="error">
        {{ health.restart.failure.reason }}（{{ formatDateTime(health.restart.failure.at) }}）
      </span>
      <span v-else>无（<code>data/restart-failed.json</code> 不存在）</span>
    </dd>
    <dt>最近回滚</dt>
    <dd>
      <span v-if="health.restart.rollback">
        {{ health.restart.rollback.reason }}（{{ formatDateTime(health.restart.rollback.at) }}）
      </span>
      <span v-else>无（<code>data/rollback-notice.json</code> 不存在）</span>
    </dd>
    <dt>坏构建留证</dt>
    <dd>
      <span v-if="health.restart.brokenBuild" class="badge warning">
        存在 data/dist-broken（历史上换过一次坏构建）
      </span>
      <span v-else>无</span>
    </dd>
  </dl>
</template>
