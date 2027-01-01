<script setup lang="ts">
import type { AdminApiTasksView } from "@/api/admin";
import { formatCadence, formatDateTime } from "@/lib/format";

/** 周期任务监测（`GET /api/tasks`）+ 待生效的部署。 */
defineProps<{ tasks: AdminApiTasksView }>();
</script>

<template>
  <h2 class="section-title">定时任务</h2>
  <p class="section-sub">
    <span v-if="!tasks.started" class="error">调度已停止，以下任务均不会运行。</span>
    <template v-else>
      每 {{ formatCadence(tasks.intervalMs, tasks.intervalMs) }}检查一次。依赖的模块出错时会跳过，恢复后立即补充执行。
    </template>
  </p>
  <div class="table-wrap fold">
    <table class="table cards">
      <thead>
        <tr>
          <th>任务</th>
          <th>状态</th>
          <th>间隔</th>
          <th>上次执行</th>
          <th>下次最早</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="task in tasks.tasks" :key="task.name">
          <td data-label="任务"><code>{{ task.name }}</code></td>
          <td data-label="状态">
            <span v-if="!task.enabled" class="badge danger">模块出错，已跳过</span>
            <span v-else-if="!tasks.started" class="badge">已停</span>
            <span v-else class="badge ok">正常</span>
          </td>
          <td data-label="间隔">{{ formatCadence(task.minIntervalMs, tasks.intervalMs) }}</td>
          <td data-label="上次执行" class="nowrap">{{ formatDateTime(task.lastRunAt) }}</td>
          <td data-label="下次最早" class="nowrap">{{ formatDateTime(task.nextRunAt) }}</td>
        </tr>
      </tbody>
    </table>
  </div>

  <section v-if="tasks.deploy" class="panel pad">
    <h2 class="panel-title">有待生效的新版本</h2>
    <dl class="facts">
      <dt>版本</dt>
      <dd>v{{ tasks.deploy.currentVersion }} 切换到 v{{ tasks.deploy.targetVersion }}</dd>
      <dt>发现时间</dt>
      <dd>{{ formatDateTime(tasks.deploy.detectedAt) }}</dd>
      <dt>计划重启</dt>
      <dd>{{ formatDateTime(tasks.deploy.deadlineAt) }}</dd>
    </dl>
  </section>
</template>
