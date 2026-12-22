<script setup lang="ts">
import { onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiHealthView,
  type AdminApiStatus,
  type AdminApiTasksView,
  type AdminApiTokensView,
} from "@/api/admin";
import { ApiError } from "@/api/client";
import PageFeedback from "@/components/PageFeedback.vue";
import { useTask } from "@/composables/useTask";
import { formatUptime } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import LoginTokens from "@/views/status/LoginTokens.vue";
import RuntimeHealth from "@/views/status/RuntimeHealth.vue";
import TaskMonitor from "@/views/status/TaskMonitor.vue";

/**
 * 状态看板（E2-c / 运维面）：`GET /api/status` + 周期任务监测 `GET /api/tasks` +
 * 运维只读 `GET /api/health` + 登录令牌 `GET /api/tokens`。
 *
 * 平台级信息，服务端要**平台超管 240**（见 docs/ADMIN-API.md 的 E1-g），
 * 所以非超管这里只显示一句说明、连请求都不发。
 * 各区块拆在 `views/status/`，动作（重试 / 回滚 / 吊销）由区块自己发，数据由这里统一持有。
 */
const session = useSessionStore();
const status = ref<AdminApiStatus | null>(null);
const tasks = ref<AdminApiTasksView | null>(null);
const health = ref<AdminApiHealthView | null>(null);
const tokens = ref<AdminApiTokensView | null>(null);
const error = ref("");
const { pending: loading, run } = useTask((text) => {
  error.value = text;
});

/** 只读巡检模式（`pnpm admin:api`）没有调度器与内存态：那几个端点回 503，不该把整页打成错误。 */
async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (err) {
    if (err instanceof ApiError && err.status === 503) {
      return null;
    }
    throw err;
  }
}

async function load(): Promise<void> {
  if (!session.isSuperAdmin) {
    return;
  }
  await run(async () => {
    // 四个都拿到才一起换上，避免半新半旧
    [status.value, tasks.value, health.value, tokens.value] = await Promise.all([
      adminApi.status(),
      orNull(adminApi.tasks()),
      orNull(adminApi.health()),
      orNull(adminApi.tokens()),
    ]);
    error.value = "";
  });
}

onMounted(load);

// —— 区块动作之后的局部刷新（不复用 `load()`，免得把整页打成 loading）
async function refreshRuntime(): Promise<void> {
  [health.value, tasks.value] = await Promise.all([
    orNull(adminApi.health()),
    orNull(adminApi.tasks()),
  ]);
}

async function refreshHealth(): Promise<void> {
  health.value = await orNull(adminApi.health());
}

async function refreshTokens(): Promise<void> {
  tokens.value = await orNull(adminApi.tokens());
}
</script>

<template>
  <section class="card">
    <h1>状态</h1>

    <p v-if="!session.isSuperAdmin" class="hint">
      需要平台超级管理员（240）才能查看运行状态。
    </p>
    <template v-else>
      <div class="toolbar">
        <button type="button" class="link" :disabled="loading" @click="load">
          刷新
        </button>
      </div>
      <PageFeedback
        :error="error"
        :loading="loading"
        :empty="status === null"
      />
      <dl v-if="status" class="facts">
        <dt>版本</dt>
        <dd><code>{{ status.version }}</code></dd>
        <dt>运行时长</dt>
        <dd>{{ formatUptime(status.uptimeMs) }}</dd>
        <dt>数据库</dt>
        <dd><code>{{ status.database }}</code></dd>
        <dt>迁移问题</dt>
        <dd>
          <span v-if="status.migrationIssues === 0">无</span>
          <span v-else class="error">
            {{ status.migrationIssues }} 条（详情在机器人的 <code>/status proc</code>）
          </span>
        </dd>
        <dt>未用登录令牌</dt>
        <dd>{{ status.activeTokens }} 张</dd>
        <dt>管理后台会话</dt>
        <dd>{{ status.sessions }} 个（重启机器人即全部失效）</dd>
      </dl>

      <TaskMonitor v-if="tasks" :tasks="tasks" />
      <p v-else-if="status && !loading" class="hint">
        本进程没有周期任务调度器（只读巡检模式）：周期任务监测只在机器人进程内那口有。
      </p>

      <!-- 运维只读：把 `/status proc` 的内容搬进来（进程 / 写队列 / 模块健康 / 恢复现场） -->
      <RuntimeHealth
        v-if="health"
        :health="health"
        :refresh-runtime="refreshRuntime"
        :refresh-health="refreshHealth"
      />
      <p v-else-if="status && !loading" class="hint">
        本进程没有运行时状态（只读巡检模式）：运维区块只在机器人进程内那口有。
      </p>

      <!-- 登录令牌（只读 + 吊销，平台超管 240）：回答「我发的登录链接还能不能被用掉」 -->
      <LoginTokens v-if="tokens" :tokens="tokens" :refresh="refreshTokens" />
      <p v-else-if="status && !loading" class="hint">
        本进程没有登录令牌仓储（内存模式）：令牌列表只在接了数据库时可用。
      </p>
    </template>
  </section>
</template>
