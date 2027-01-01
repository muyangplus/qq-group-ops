<script setup lang="ts">
import { computed, ref } from "vue";

import { adminApi } from "@/api/admin";
import ExpirySelect from "@/components/ExpirySelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import { expiryTermText } from "@/lib/expiry";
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

/** 从「查人」过来时地址里带着要拉黑谁。 */
const target = ref(new URLSearchParams(window.location.search).get("user") ?? "");
const reason = ref("");
const scope = ref<"group" | "global">("group");
const days = ref<number | null | undefined>(undefined);
const confirming = ref(false);
const { pending: busy, run } = useTask((text) => emit("failed", text));

/** 还不能提交的原因；空串 = 可以。 */
const blocked = computed((): string => {
  if (target.value.trim() === "") {
    return "请填写要拉黑的用户";
  }
  if (scope.value === "group" && props.groupId === "") {
    return "请选择群";
  }
  return days.value === null ? "请填写拉黑天数" : "";
});

/** 打开二次确认；不能提交时按钮本来就禁用，这里再挡一次。 */
function openAdd(): void {
  if (blocked.value) {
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
      days: days.value ?? undefined,
    });
    confirming.value = false;
    // 清空输入，方便接着加下一个人；范围和期限保留（常常连着加几个）
    target.value = "";
    reason.value = "";
    emit("added", response.result.message);
  });
}
</script>

<template>
  <section class="panel pad">
    <h2 class="panel-title">加入黑名单</h2>
    <div class="filters add">
      <span class="field">
        <label for="blacklist-target">用户</label>
        <input
          id="blacklist-target"
          v-model="target"
          type="text"
          placeholder="QQ号、#短码或 openid"
        />
      </span>
      <span class="field grow">
        <label for="blacklist-reason">理由（选填）</label>
        <input id="blacklist-reason" v-model="reason" type="text" maxlength="120" />
      </span>
      <span class="field">
        <label for="blacklist-scope">范围</label>
        <select id="blacklist-scope" v-model="scope">
          <option value="group">
            仅在{{ groupId === "" ? "本群" : `群 ${session.groupLabelIn(groupId)}` }}
          </option>
          <!-- 全局拉黑要平台超管 240：非超管连选项都不出现（服务端仍会 403） -->
          <option v-if="session.isSuperAdmin" value="global">所有已绑定群</option>
        </select>
      </span>
      <ExpirySelect id="blacklist-days" v-model="days" label="期限" />
      <button
        type="button"
        class="danger"
        :disabled="blocked !== ''"
        :title="blocked"
        @click="openAdd"
      >
        加入黑名单
      </button>
    </div>
  </section>

  <!-- 加入：提交前说清「会踢人」，全局那份额外警告影响面 -->
  <ModalDialog
    :open="confirming"
    :title="scope === 'global' ? '在所有群拉黑？' : '在本群拉黑？'"
    :busy="busy"
    :error="error"
    danger
    :confirm-text="scope === 'global' ? '确认全局拉黑' : '确认拉黑'"
    @close="confirming = false"
    @confirm="confirmAdd"
  >
    <p v-if="scope === 'global'">
      会把 <b>{{ target.trim() }}</b> 从<b>所有已绑定群</b>移出，并禁止再次加入。
    </p>
    <p v-else>
      会把 <b>{{ target.trim() }}</b> 移出群
      {{ groupId === "" ? "" : session.groupLabelIn(groupId) }}，并禁止再次加入；其他群不受影响。
    </p>
    <p>期限：{{ expiryTermText(days) }}。</p>
    <p>移出群<b>不可逆</b>：解除拉黑后，不会自动恢复群成员身份。</p>
    <p v-if="reason.trim()" class="muted-text">理由：{{ reason.trim() }}</p>
  </ModalDialog>
</template>

<style scoped>
.add {
  margin: 10px 0 0;
}

.grow {
  flex: 1 1 200px;
}
</style>
