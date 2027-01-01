<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { adminApi, type AdminApiPrivateMenu } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import { useTask } from "@/composables/useTask";
import MenuPreview from "@/views/private/MenuPreview.vue";

/**
 * 私信菜单的开关。
 *
 * 启用后立刻对所有人生效，所以两个方向都先确认。QQ 上已有别处配的菜单时，把那份也列出来。
 */
const menu = ref<AdminApiPrivateMenu | null>(null);
const error = ref("");
const notice = ref("");

const { pending: loading, run: runLoad } = useTask((text) => {
  error.value = text;
});
const writeError = ref("");
const { pending: busy, run: runWrite } = useTask((text) => {
  writeError.value = text;
});

async function load(): Promise<void> {
  await runLoad(async () => {
    menu.value = await adminApi.privateMenu();
    error.value = "";
  });
}

onMounted(load);
defineExpose({ load });

const STATE_TEXT: Record<
  AdminApiPrivateMenu["state"],
  { badge: string; hint: string; action: string }
> = {
  off: {
    badge: "未启用",
    hint: "启用后，成员打开与机器人的聊天时，输入框上方会显示以下菜单。",
    action: "启用",
  },
  on: { badge: "已启用", hint: "成员当前看到的菜单如下。", action: "" },
  outdated: {
    badge: "有新版菜单",
    hint: "成员看到的仍是更新前的菜单，点击「更新」可替换为以下菜单。",
    action: "更新",
  },
  other: {
    badge: "正在使用其他菜单",
    hint: "QQ 上已有并非由机器人启用的菜单，可能在 QQ 开放平台配置。",
    action: "替换为机器人菜单",
  },
};

const view = computed(() => (menu.value ? STATE_TEXT[menu.value.state] : null));
const canDisable = computed(
  () => menu.value?.state === "on" || menu.value?.state === "outdated",
);

const confirming = ref<"enable" | "disable" | null>(null);

function ask(action: "enable" | "disable"): void {
  confirming.value = action;
  notice.value = "";
  writeError.value = "";
}

async function apply(): Promise<void> {
  const action = confirming.value;
  await runWrite(async () => {
    const result =
      action === "disable"
        ? await adminApi.disablePrivateMenu()
        : await adminApi.enablePrivateMenu(menu.value?.state === "other");
    menu.value = result.menu;
    notice.value = result.message;
    confirming.value = null;
  });
}
</script>

<template>
  <section class="panel pad">
    <h2 class="panel-title">
      私信菜单
      <span v-if="view" id="menu-state" class="badge ml-1" :class="{ ok: menu?.state === 'on', warning: menu?.state === 'outdated' }">{{ view.badge }}</span>
    </h2>
    <PageFeedback :error="error" :loading="loading" :empty="menu === null" />
    <p v-if="notice" id="menu-notice" class="ok" role="status">{{ notice }}</p>

    <template v-if="menu && view">
      <p class="muted-text">{{ view.hint }}</p>
      <template v-if="menu.state === 'other'">
        <h3>当前菜单</h3>
        <MenuPreview id="menu-current" :items="menu.current" />
        <h3>机器人菜单</h3>
      </template>
      <MenuPreview id="menu-ours" :items="menu.ours" />
      <div class="actions">
        <button v-if="view.action" id="menu-enable" type="button" :disabled="busy" @click="ask('enable')">
          {{ view.action }}
        </button>
        <button v-if="canDisable" id="menu-disable" type="button" class="link" :disabled="busy" @click="ask('disable')">
          停用
        </button>
      </div>

      <ModalDialog
        :open="confirming !== null"
        :title="confirming === 'disable' ? '停用私信菜单？' : `${view.action}？`"
        :confirm-text="confirming === 'disable' ? '确认停用' : '确认'"
        :danger="confirming === 'disable' || menu.state === 'other'"
        :busy="busy"
        :error="writeError"
        @close="confirming = null"
        @confirm="apply"
      >
        <p v-if="confirming === 'disable'">
          {{ menu.restores ? "将恢复为启用前的菜单。" : "成员的私信中不再显示菜单，指令仍可正常使用。" }}
        </p>
        <p v-else-if="menu.state === 'other'">
          所有成员的私信菜单将立即替换。当前菜单会保存，停用时恢复。
        </p>
        <p v-else>所有成员的私信中将立即显示该菜单，可随时停用。</p>
      </ModalDialog>
    </template>
  </section>
</template>

<style scoped>
h3 {
  margin: 14px 0 0;
  font-size: 0.875rem;
}
</style>
