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
import PageHead from "@/components/PageHead.vue";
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
  <section>
    <PageHead title="运行状态" sub="机器人现在是否正常，哪里出了问题。">
      <button
        v-if="session.isSuperAdmin"
        type="button"
        class="link"
        :disabled="loading"
        @click="load"
      >
        刷新
      </button>
    </PageHead>

    <p v-if="!session.isSuperAdmin" class="panel placeholder hint">
      需要平台超级管理员（240）才能查看运行状态。
    </p>
    <template v-else>
      <PageFeedback
        :error="error"
        :loading="loading"
        :empty="status === null"
      />
      <section v-if="status" class="panel pad">
        <dl class="stats">
          <div>
            <dt>版本</dt>
            <dd>{{ status.version }}</dd>
          </div>
          <div>
            <dt>已运行</dt>
            <dd>{{ formatUptime(status.uptimeMs) }}</dd>
          </div>
          <div>
            <dt>已登录后台</dt>
            <dd>{{ status.sessions }}</dd>
          </div>
          <div>
            <dt>没用过的登录链接</dt>
            <dd>{{ status.activeTokens }}</dd>
          </div>
        </dl>
        <p v-if="status.migrationIssues > 0" class="error migration">
          数据库升级有 {{ status.migrationIssues }} 个问题，私信机器人 <code>/status proc</code> 看详情。
        </p>
      </section>

      <!-- 运维只读：把 `/status proc` 的内容搬进来（进程 / 写队列 / 模块健康 / 恢复现场） -->
      <RuntimeHealth
        v-if="health"
        :health="health"
        :database="status?.database ?? ''"
        :refresh-runtime="refreshRuntime"
        :refresh-health="refreshHealth"
      />
      <p v-else-if="status && !loading" class="panel placeholder">
        现在是只读巡检模式，看不到模块和部署状态。
      </p>

      <TaskMonitor v-if="tasks" :tasks="tasks" />
      <p v-else-if="status && !loading" class="panel placeholder">
        现在是只读巡检模式，没有定时任务在跑。
      </p>

      <!-- 登录令牌（只读 + 吊销，平台超管 240）：回答「我发的登录链接还能不能被用掉」 -->
      <LoginTokens v-if="tokens" :tokens="tokens" :refresh="refreshTokens" />
      <p v-else-if="status && !loading" class="panel placeholder">
        没有接数据库，看不到登录链接。
      </p>
    </template>
  </section>
</template>

<style scoped>
.migration {
  margin-top: 12px;
}
</style>
