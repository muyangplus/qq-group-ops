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
  <h2 class="section-title">功能模块</h2>
  <p class="section-sub">
    某个模块出错时，它负责的功能会停用。修好数据或环境后点「重试加载」就能恢复，<b>不用重启机器人</b>。
  </p>
  <p
    v-if="notice"
    id="module-retry-notice"
    :class="notice.ok ? 'ok' : 'error'"
    role="status"
  >
    {{ notice.text }}
  </p>
  <p v-if="modules.length === 0" class="panel placeholder">没有可展示的模块。</p>
  <div v-else class="table-wrap fold">
    <table id="health-modules" class="table cards">
      <thead>
        <tr>
          <th>模块</th>
          <th>状态</th>
          <th>错误</th>
          <th class="end">操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="module in modules" :key="module.key">
          <td data-label="模块">
            <div><span class="strong">{{ module.label }}</span> <code>{{ module.key }}</code></div>
          </td>
          <td data-label="状态"><StatusBadge kind="module" :value="module.state" /></td>
          <td data-label="错误" class="reason" :class="{ blank: !module.error }">
            <span v-if="module.error" class="error">{{ module.error }}</span>
            <template v-else>—</template>
          </td>
          <td class="ops" :class="{ blank: module.state === 'ready' }">
            <div class="row-actions">
              <button
                type="button"
                class="link"
                :disabled="module.state === 'ready' || retrying.length > 0"
                @click="retryModule(module.key)"
              >
                {{ retrying === module.key ? "重试中…" : "重试加载" }}
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
/* 手机上正常的模块只留名字和状态，不用滚一长串灰按钮 */
@media (max-width: 860px) {
  .table.cards td.blank {
    display: none;
  }
}
</style>
