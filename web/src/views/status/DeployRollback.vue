<script setup lang="ts">
import { ref } from "vue";

import { adminApi, type AdminApiDeployState } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { errorText } from "@/lib/errors";

/**
 * 部署状态与回滚（ADR-0065，平台超管 240）。
 *
 * 回滚不是「把文件换回去」：它走的是与安装新包**同一套**流程（重新应用
 * `data/packages/` 里的上一个包 → 指纹自证 → 整目录替换 → 重启），
 * 所以这里只负责二次确认与展示回执，校验与替换全在服务端安装器里。
 */
const props = defineProps<{
  /** 没装配安装器时没有这个字段；没有上一个包时不带 `rollbackVersion`（按钮随之隐藏）。 */
  deploy: AdminApiDeployState | undefined;
  refresh: () => Promise<void>;
}>();

const confirming = ref(false);
const busy = ref(false);
/** 上一次操作的回执（成功 / 失败都显示服务端给的原话）。 */
const notice = ref<{ ok: boolean; text: string } | null>(null);

async function confirmRollback(): Promise<void> {
  busy.value = true;
  notice.value = null;
  try {
    const response = await adminApi.rollbackDeploy();
    notice.value = { ok: response.result.ok, text: response.result.message };
    // 回滚成功会把现役产物换成旧版本（并重启）；刷新健康表看新的部署状态
    await props.refresh();
  } catch (err) {
    notice.value = { ok: false, text: errorText(err) };
  } finally {
    busy.value = false;
    confirming.value = false;
  }
}
</script>

<template>
  <h3 class="sub-title">部署</h3>
  <dl class="facts">
    <dt>当前生效版本</dt>
    <dd>
      <code>{{ deploy?.appliedVersion || "—" }}</code>
      <span v-if="!deploy" class="hint">
        （没有部署状态：本进程没装配包安装器）
      </span>
    </dd>
    <dt>回滚</dt>
    <dd>
      <template v-if="deploy?.rollbackVersion">
        <button type="button" class="link" :disabled="busy" @click="confirming = true">
          回滚到 v{{ deploy?.rollbackVersion }}
        </button>
        <span class="hint">
          重新应用 <code>data/packages/</code> 里的上一个包（同一套指纹自证），
          改完要重启才生效。
        </span>
      </template>
      <span v-else-if="deploy" class="hint">
        没有可回滚的上一个包（<code>data/packages/</code> 为空或 <code>deploy-state.json</code> 里没有上一版）。
      </span>
      <span v-else>—</span>
    </dd>
  </dl>
  <p
    v-if="notice"
    id="deploy-rollback-notice"
    :class="notice.ok ? 'hint' : 'error'"
  >
    {{ notice.text }}
  </p>

  <!-- 部署回滚（ADR-0065）：把现役产物换成上一个包，改完重启才生效，所以先确认 -->
  <ModalDialog
    :open="confirming"
    title="确认回滚到上一版本？"
    confirm-text="确认回滚"
    :busy="busy"
    @confirm="confirmRollback"
    @close="confirming = false"
  >
    <p>
      会重新应用 <code>data/packages/</code> 里的上一个包（同一套 sha / 指纹自证 + 整目录替换），
      然后<b>重启机器人</b>加载它 —— 当前版本会被换下去，期间机器人约几秒不可用。
    </p>
    <p v-if="deploy?.rollbackVersion" class="hint">
      v{{ deploy?.appliedVersion }} → v{{ deploy?.rollbackVersion }}
    </p>
    <p class="hint">
      回滚会作废 FTP 同步状态，所以下一轮 CD 会自动全量上传（一次性，不是每次都全量）。
    </p>
  </ModalDialog>
</template>
