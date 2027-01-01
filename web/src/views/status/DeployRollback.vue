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
  <h2 class="panel-title">部署</h2>
  <dl class="facts">
    <dt>当前版本</dt>
    <dd>
      <template v-if="deploy">{{ deploy.appliedVersion ? `v${deploy.appliedVersion}` : "—" }}</template>
      <span v-else class="hint">无部署状态（部署包安装器不可用）</span>
    </dd>
    <template v-if="deploy">
      <dt>回滚</dt>
      <dd>
        <button
          v-if="deploy.rollbackVersion"
          type="button"
          class="link"
          :disabled="busy"
          @click="confirming = true"
        >
          回滚到 v{{ deploy.rollbackVersion }}
        </button>
        <span v-else class="hint">没有可回滚的部署包</span>
      </dd>
    </template>
  </dl>
  <p
    v-if="notice"
    id="deploy-rollback-notice"
    :class="notice.ok ? 'ok' : 'error'"
    role="status"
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
    <p v-if="deploy?.rollbackVersion">
      v{{ deploy.appliedVersion }} 切换到 <b>v{{ deploy.rollbackVersion }}</b>。
    </p>
    <p>将重新安装服务器上保存的上一个部署包，然后<b>重启机器人</b>，期间约有几秒无法使用。</p>
    <p>下一次自动部署会重新上传全部文件，仅此一次。</p>
  </ModalDialog>
</template>
