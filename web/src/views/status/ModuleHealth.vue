<script setup lang="ts">
import { ref } from "vue";

import { adminApi, type AdminApiHealthView } from "@/api/admin";
import StatusBadge from "@/components/StatusBadge.vue";
import { errorText } from "@/lib/errors";

/** 模块健康 + 降级模块的「重试加载」（平台超管 240）。 */
const props = defineProps<{
  modules: AdminApiHealthView["modules"];
  refresh: () => Promise<void>;
}>();

/** 正在重试加载的模块 key（空 = 没有请求在跑，按钮全可用）。 */
const retrying = ref("");
/** 上一次操作的回执（成功 / 失败都显示服务端给的原话）。 */
const notice = ref<{ ok: boolean; text: string } | null>(null);

/**
 * 重试加载一个降级模块：与机器人 `/status proc` 的「重试加载」是**同一个领域入口**
 * （幂等，只重跑该模块的 `load()`）。
 */
async function retryModule(key: string): Promise<void> {
  if (retrying.value.length > 0) {
    return;
  }
  retrying.value = key;
  notice.value = null;
  try {
    const response = await adminApi.retryModule(key);
    notice.value = { ok: response.result.recovered, text: response.result.message };
    await props.refresh();
  } catch (err) {
    notice.value = { ok: false, text: errorText(err) };
  } finally {
    retrying.value = "";
  }
}
</script>

<template>
  <h3 class="sub-title">模块健康</h3>
  <p v-if="modules.length === 0" class="hint">没有可展示的模块状态。</p>
  <div v-else class="table-wrap">
    <table id="health-modules" class="table cards">
      <thead>
        <tr>
          <th>模块</th>
          <th>状态</th>
          <th>错误</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="module in modules" :key="module.key">
          <td data-label="模块"><code>{{ module.key }}</code> {{ module.label }}</td>
          <td data-label="状态">
            <StatusBadge kind="module" :value="module.state" />
          </td>
          <td data-label="错误" class="reason">
            <span v-if="module.error" class="error">{{ module.error }}</span>
            <span v-else>—</span>
          </td>
          <td data-label="操作">
            <button
              type="button"
              class="link"
              :disabled="module.state === 'ready' || retrying.length > 0"
              @click="retryModule(module.key)"
            >
              {{ retrying === module.key ? "重试中…" : "重试加载" }}
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <p
    v-if="notice"
    id="module-retry-notice"
    :class="notice.ok ? 'hint' : 'error'"
  >
    {{ notice.text }}
  </p>
  <p class="hint">
    模块降级后它负责的功能会停用（那一轮周期任务也会被整轮跳过）；
    修好数据 / 环境后点「重试加载」就能恢复该功能域，<b>不用重启进程</b>
    （与机器人 <code>/status proc</code> 的重试加载是同一个入口，幂等）。
  </p>
</template>
