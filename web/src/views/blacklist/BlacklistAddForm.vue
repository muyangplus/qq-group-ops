<script setup lang="ts">
import { ref } from "vue";

import { adminApi } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import { useSessionStore } from "@/stores/session";

/** 「加入黑名单」表单 + 二次确认；目标给 QQ号 / #短码 / openid 原文，具体解析交给后端。 */
const props = defineProps<{
  /** 当前选中的群（内部 id）；空串 = 还没选。 */
  groupId: string;
  /** 服务端给的失败原因（页面持有）。 */
  error: string;
}>();

const emit = defineEmits<{
  /** 打开了确认弹窗（页面据此清掉上一次的回执）。 */
  opened: [];
  added: [message: string];
  failed: [text: string];
}>();

const session = useSessionStore();

const target = ref("");
const reason = ref("");
const scope = ref<"group" | "global">("group");
const confirming = ref(false);
const { pending: busy, run } = useTask((text) => emit("failed", text));

/** 打开二次确认；目标为空 / 本群没选群时按钮本来就禁用，这里再挡一次。 */
function openAdd(): void {
  if (target.value.trim() === "") {
    return;
  }
  if (scope.value === "group" && props.groupId === "") {
    return;
  }
  emit("opened");
  confirming.value = true;
}

async function confirmAdd(): Promise<void> {
  const userId = target.value.trim();
  if (userId === "") {
    return;
  }
  await run(async () => {
    const response = await adminApi.addBlacklist({
      scope: scope.value,
      // 全局条目没有群（后端只在 scope=group 时要 group）；本群必须带当前群
      group: scope.value === "group" ? props.groupId : undefined,
      userId,
      reason: reason.value.trim() === "" ? undefined : reason.value.trim(),
    });
    confirming.value = false;
    // 清空输入，方便接着加下一个人；范围保留（超管可能连加几个全局）
    target.value = "";
    reason.value = "";
    emit("added", response.result.message);
  });
}
</script>

<template>
  <h2 class="section-title">加入黑名单</h2>
  <div class="toolbar">
    <span class="field">
      <label for="blacklist-target">目标</label>
      <input
        id="blacklist-target"
        v-model="target"
        type="text"
        placeholder="QQ号 / #短码 / openid"
      />
    </span>
    <span class="field">
      <label for="blacklist-reason">理由</label>
      <input
        id="blacklist-reason"
        v-model="reason"
        type="text"
        maxlength="120"
        placeholder="可选"
      />
    </span>
    <span class="field">
      <label for="blacklist-scope">范围</label>
      <select id="blacklist-scope" v-model="scope">
        <option value="group">
          本群{{ groupId === "" ? "" : `（${session.groupLabelIn(groupId)}）` }}
        </option>
        <!-- 全局拉黑要平台超管 240：非超管连选项都不出现（服务端仍会 403） -->
        <option v-if="session.isSuperAdmin" value="global">
          全局（所有已绑定群）
        </option>
      </select>
    </span>
    <button
      type="button"
      :disabled="
        target.trim() === '' || (scope === 'group' && groupId === '')
      "
      :title="
        target.trim() === ''
          ? '先填目标（QQ号 / #短码 / openid）'
          : scope === 'group' && groupId === ''
            ? '先选一个群：本群黑名单是群维度的'
            : '加入黑名单（提交前确认）'
      "
      @click="openAdd"
    >
      加入黑名单
    </button>
  </div>

  <!-- 加入：提交前说清「会踢人」，全局那份额外警告影响面 -->
  <ModalDialog
    :open="confirming"
    :title="scope === 'global' ? '加入全局黑名单？' : '加入本群黑名单？'"
    :busy="busy"
    :error="error"
    :danger="scope === 'global'"
    :confirm-text="scope === 'global' ? '确认全局拉黑' : '确认拉黑'"
    @close="confirming = false"
    @confirm="confirmAdd"
  >
    <p class="hint">
      目标 <code>{{ target.trim() }}</code> · 范围
      {{
        scope === "global"
          ? "全局（所有已绑定群）"
          : `本群 ${groupId === "" ? "" : session.groupLabelIn(groupId)}`
      }}
    </p>
    <p v-if="scope === 'global'" class="hint">
      会影响<b>所有已绑定群</b>，并把人从所有群移出；<b>不可逆</b>。
      只有平台超管能操作。
    </p>
    <p v-else class="hint">
      会把人移出本群并加入本群黑名单（<b>不可逆</b>）；本群黑名单只影响该群。
    </p>
    <p v-if="reason.trim()" class="hint">理由：{{ reason.trim() }}</p>
  </ModalDialog>
</template>
