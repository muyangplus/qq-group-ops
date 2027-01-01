<script setup lang="ts">
import { computed, ref } from "vue";

import { adminApi, type AdminApiEntityRef } from "@/api/admin";
import ExpirySelect from "@/components/ExpirySelect.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useTask } from "@/composables/useTask";
import { entityLabel } from "@/lib/entity";
import { MODERATOR_LEVEL, useSessionStore } from "@/stores/session";

/** 在「个人记录」里直接拉黑这个人：人已经定了，只要选群、期限和理由。 */
const props = defineProps<{
  userId: string;
  person: AdminApiEntityRef;
  /** 这个人最近有记录的群，默认选它。 */
  recentGroup: string | undefined;
  /** 已经拉黑过的群，不再列出来。 */
  blockedGroups: readonly string[];
  /** 服务端给的失败原因（页面持有）。 */
  error: string;
}>();

const emit = defineEmits<{ done: [message: string]; failed: [text: string] }>();

const session = useSessionStore();
const { groupsAt } = useGroupScope();
const options = computed(() =>
  groupsAt(MODERATOR_LEVEL).filter((groupId) => !props.blockedGroups.includes(groupId)),
);

/** 下拉里「所有已绑定群」那一项的值；真正的群 id 不会是它。 */
const EVERY_GROUP = "*";

const opened = ref(false);
const group = ref("");
const reason = ref("");
const days = ref<number | null | undefined>(undefined);
const { pending: busy, run } = useTask((text) => emit("failed", text));

function open(): void {
  group.value =
    props.recentGroup !== undefined && options.value.includes(props.recentGroup)
      ? props.recentGroup
      : options.value.length === 1
        ? options.value[0]!
        : "";
  reason.value = "";
  days.value = undefined;
  opened.value = true;
}

async function confirm(): Promise<void> {
  if (group.value === "") {
    emit("failed", "请选择要拉黑的群。");
    return;
  }
  if (days.value === null) {
    emit("failed", "请填写拉黑天数。");
    return;
  }
  const everywhere = group.value === EVERY_GROUP;
  await run(async () => {
    const { result } = await adminApi.addBlacklist({
      scope: everywhere ? "global" : "group",
      group: everywhere ? undefined : group.value,
      userId: props.userId,
      reason: reason.value.trim() || undefined,
      days: days.value ?? undefined,
    });
    opened.value = false;
    emit("done", result.message);
  });
}
</script>

<template>
  <button
    v-if="options.length > 0 || session.isSuperAdmin"
    type="button"
    class="link danger"
    @click="open"
  >
    拉黑
  </button>
  <ModalDialog
    :open="opened"
    :title="`拉黑 ${entityLabel(person, userId)}？`"
    danger
    confirm-text="确认拉黑"
    :busy="busy"
    :error="error"
    @close="opened = false"
    @confirm="confirm"
  >
    <div class="grid gap-3">
      <span class="field">
        <label for="person-block-group">选择群</label>
        <GroupSelect
          id="person-block-group"
          v-model="group"
          aria-label="选择群"
          :remember="false"
          :group-ids="options"
          empty-label="选择群"
        >
          <!-- 全局拉黑要平台超管：别人连选项都不出现（服务端仍会 403） -->
          <option v-if="session.isSuperAdmin" :value="EVERY_GROUP">所有已绑定群</option>
        </GroupSelect>
      </span>
      <ExpirySelect v-if="opened" id="person-block-days" v-model="days" label="期限" />
      <span class="field">
        <label for="person-block-reason">理由（选填）</label>
        <input id="person-block-reason" v-model="reason" type="text" maxlength="120" />
      </span>
      <p>
        将把该成员移出{{ group === EVERY_GROUP ? "所有已绑定群" : "该群" }}，并禁止再次加入。移出群<b>不可逆</b>，解除拉黑后不会自动恢复群成员身份。
      </p>
    </div>
  </ModalDialog>
</template>
