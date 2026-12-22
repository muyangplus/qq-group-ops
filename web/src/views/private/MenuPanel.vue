<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiPrivateMenu,
  type AdminApiPrivateMenuItem,
} from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import { useTask } from "@/composables/useTask";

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
    hint: "启用后，成员打开和机器人的聊天，输入框上方会出现下面这些菜单。",
    action: "启用",
  },
  on: { badge: "已启用", hint: "成员现在看到的就是下面这些。", action: "" },
  outdated: {
    badge: "有新版菜单",
    hint: "成员看到的还是更新前的菜单，点「更新」换成下面这份。",
    action: "更新",
  },
  other: {
    badge: "用的是别处配的菜单",
    hint: "QQ 上已经有一份不是机器人启用的菜单，可能是在 QQ 开放平台配的。",
    action: "换成机器人的菜单",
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

/** 点了会填进输入框的指令；有子菜单时一行一项。 */
function describe(item: AdminApiPrivateMenuItem): string {
  return item.items
    ? item.items.map((child) => `${child.name}：${(child.action ?? "").trim()}`).join("\n")
    : (item.action ?? "");
}
</script>

<template>
  <section class="panel pad">
    <h2 class="panel-title">
      私信菜单
      <span v-if="view" id="menu-state" class="badge">{{ view.badge }}</span>
    </h2>
    <PageFeedback :error="error" :loading="loading" :empty="menu === null" />
    <p v-if="notice" id="menu-notice" class="ok" role="status">{{ notice }}</p>

    <template v-if="menu && view">
      <p class="muted-text">{{ view.hint }}</p>
      <template v-if="menu.state === 'other'">
        <h3>现在的菜单</h3>
        <dl id="menu-current" class="menu">
          <div v-for="(item, index) in menu.current" :key="index">
            <dt>{{ item.name }}</dt>
            <dd>{{ describe(item) }}</dd>
          </div>
        </dl>
        <h3>机器人的菜单</h3>
      </template>
      <dl id="menu-ours" class="menu">
        <div v-for="item in menu.ours" :key="item.name">
          <dt>{{ item.name }}</dt>
          <dd>{{ describe(item) }}</dd>
        </div>
      </dl>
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
          {{ menu.restores ? "会恢复成启用前的那份菜单。" : "成员的私信里不再显示菜单，指令照常能用。" }}
        </p>
        <p v-else-if="menu.state === 'other'">
          所有人的私信菜单会立刻换掉。现在这份会存起来，以后停用时恢复。
        </p>
        <p v-else>所有人的私信里会立刻出现这份菜单，随时可以停用。</p>
      </ModalDialog>
    </template>
  </section>
</template>

<style scoped>
h3 {
  margin: 14px 0 0;
  font-size: 0.875rem;
}

.menu {
  display: grid;
  gap: 6px;
  margin: 10px 0 14px;
}

.menu > div {
  display: grid;
  grid-template-columns: 5.5em minmax(0, 1fr);
  gap: 12px;
}

.menu dt {
  font-weight: 600;
}

.menu dd {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-line;
}
</style>
