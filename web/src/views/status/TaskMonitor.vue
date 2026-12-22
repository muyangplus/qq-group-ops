<script setup lang="ts">
import type { AdminApiTasksView } from "@/api/admin";
import { formatCadence, formatDateTime } from "@/lib/format";

/** 周期任务监测（`GET /api/tasks`）+ 待生效的部署。 */
defineProps<{ tasks: AdminApiTasksView }>();
</script>

<template>
  <h2 class="section-title">周期任务监测</h2>
  <p class="hint">
    统一扫描周期 <b>{{ formatCadence(tasks.intervalMs, tasks.intervalMs) }}</b>
    （<code>SCAN_INTERVAL_MS</code>，{{ tasks.started ? "调度器运行中" : "调度器已停：周期任务全部不跑" }}）。
    保留清理 / 活动提醒 / 申诉轮转 / 待审批 TTL / 部署监测都挂在这一个节拍上；
    「降级」= 依赖的模块不可用，那一轮整轮跳过（模块恢复后立刻补跑）。
  </p>
  <div class="table-wrap">
    <table class="table cards">
      <thead>
        <tr>
          <th>任务</th>
          <th>节拍</th>
          <th>状态</th>
          <th>上次执行</th>
          <th>下次最早</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="task in tasks.tasks" :key="task.name">
          <td data-label="任务"><code>{{ task.name }}</code></td>
          <td data-label="节拍">{{ formatCadence(task.minIntervalMs, tasks.intervalMs) }}</td>
          <td data-label="状态">
            <span v-if="!task.enabled" class="badge danger">降级跳过</span>
            <span v-else-if="!tasks.started" class="hint">已停</span>
            <span v-else>正常</span>
          </td>
          <td data-label="上次执行" class="nowrap">{{ formatDateTime(task.lastRunAt) }}</td>
          <td data-label="下次最早" class="nowrap">{{ formatDateTime(task.nextRunAt) }}</td>
        </tr>
      </tbody>
    </table>
  </div>

  <template v-if="tasks.deploy">
    <h3 class="sub-title">待生效的部署</h3>
    <dl class="facts">
      <dt>目标版本</dt>
      <dd><code>v{{ tasks.deploy.targetVersion }}</code>（服务器上已就绪）</dd>
      <dt>当前运行</dt>
      <dd><code>v{{ tasks.deploy.currentVersion }}</code></dd>
      <dt>检测时间</dt>
      <dd>{{ formatDateTime(tasks.deploy.detectedAt) }}</dd>
      <dt>计划重启</dt>
      <dd>{{ formatDateTime(tasks.deploy.deadlineAt) }}</dd>
    </dl>
  </template>
</template>
