<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { adminApi } from "@/api/admin";
import DurationInput from "@/components/DurationInput.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import ExpirySelect from "@/components/ExpirySelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { useTask } from "@/composables/useTask";
import { readableActions } from "@/lib/duration";
import { orDash } from "@/lib/format";
import {
  MUTE_PRESETS,
  buildPunishBody,
  punishDialogTexts,
  punishNotice,
  type PunishTarget,
} from "@/views/punishments/punishAction";

/**
 * 处罚动作的二次确认：一个弹窗承载四种动作（动作不同、后果不同，但确认流程一样）。
 *
 * 失败不自动关弹窗：错误同时显示在弹窗里，弹窗里的输入也还在，用户可改可退。
 */
const props = defineProps<{
  target: PunishTarget | null;
  /** 服务端给的失败原因（页面持有）。 */
  error: string;
}>();

const emit = defineEmits<{
  close: [];
  done: [message: string];
  failed: [text: string];
}>();

/** 解除说明 / 拉黑理由：同一个输入框，按动作决定塞进 `note` 还是 `reason`。 */
const note = ref("");
/** 禁言秒数用**字符串**存：没选、非数字、负数要在弹窗里就拦住。 */
const secondsInput = ref("");
/** 拉黑多久；`undefined` = 永久。 */
const days = ref<number | null | undefined>(undefined);
/** 弹窗内的输入错误；服务端错误走页面级 `failed`，两者不混。 */
const inputError = ref("");
const { pending: busy, run } = useTask((text) => emit("failed", text));

const texts = computed(() => punishDialogTexts(props.target));

/** 每次打开都清掉上一次的输入，防止误提交旧值。 */
watch(
  () => props.target,
  (target) => {
    if (target === null) {
      return;
    }
    note.value = "";
    // 不替人选时长：默认填 0 会让直接点确认的人误解除禁言
    secondsInput.value = "";
    days.value = undefined;
    inputError.value = "";
  },
);

async function confirmAction(): Promise<void> {
  const target = props.target;
  if (target === null) {
    return;
  }
  const body = buildPunishBody(target, {
    note: note.value,
    seconds: secondsInput.value,
    days: days.value,
  });
  if (typeof body === "string") {
    inputError.value = body;
    return;
  }
  inputError.value = "";
  await run(async () => {
    const response = await adminApi.punish(target.record.code, target.action, body);
    emit("done", punishNotice(response.result));
  });
}
</script>

<template>
  <ModalDialog
    :open="target !== null"
    :title="texts.title"
    :busy="busy"
    :error="error"
    :danger="texts.danger"
    :confirm-text="texts.confirm"
    @close="emit('close')"
    @confirm="confirmAction"
  >
    <template v-if="target">
      <p class="hint">
        被处罚人
        <EntityLabel
          :entity="target.record.target"
          :fallback="target.record.userId"
          :details="false"
        />
        · 群
        <EntityLabel
          :entity="target.record.group"
          :fallback="target.record.groupId"
          :details="false"
        />
        · 处罚短码 <code>{{ target.record.code }}</code>
      </p>
      <p class="hint">
        当时的处罚：{{ orDash(readableActions(target.record.actions)) }}<template
          v-if="target.record.ruleReason"
        >，原因：{{ target.record.ruleReason }}</template>
      </p>

      <template v-if="target.action === 'release'">
        <p class="hint">
          会<b>逐项撤销</b>这项处罚（解除禁言 / 解除拉黑等）。
          <b>撤回消息与移出群不可逆</b>，不会恢复。
        </p>
        <label for="punish-note">解除说明（可选，写进记录）</label>
        <input id="punish-note" v-model="note" type="text" maxlength="120" />
      </template>

      <template v-else-if="target.action === 'mute'">
        <p class="hint">
          从现在起重新算。选好后点「确认修改」才生效。
        </p>
        <div class="chips">
          <button
            v-for="preset in MUTE_PRESETS"
            :key="preset.seconds"
            type="button"
            class="chip pick"
            :aria-pressed="secondsInput === String(preset.seconds)"
            @click="secondsInput = String(preset.seconds)"
          >
            {{ preset.label }}
          </button>
        </div>
        <label for="punish-seconds">或者自己填</label>
        <DurationInput id="punish-seconds" v-model="secondsInput" />
      </template>

      <template v-else-if="target.action === 'kick'">
        <p class="hint">
          <b>不可逆</b>：会把当事人移出本群，移出后不会自动拉回来。
        </p>
      </template>

      <template v-else>
        <p v-if="target.scope === 'global'" class="hint">
          会影响<b>所有已绑定群</b>，并把人从这些群移出；<b>不可逆</b>。
          只有平台超管能操作。
        </p>
        <p v-else class="hint">
          默认会同时把人移出本群并加入本群黑名单（<b>不可逆</b>）；
          本群黑名单只影响本群。
        </p>
        <label for="punish-reason">拉黑理由（可选）</label>
        <input id="punish-reason" v-model="note" type="text" maxlength="120" />
        <ExpirySelect
          v-if="target.action === 'blacklist'"
          id="punish-days"
          :key="target.record.recordId"
          v-model="days"
          label="拉黑多久"
        />
      </template>

      <p v-if="inputError" class="error">{{ inputError }}</p>
      <p class="hint">
        如果对方正在对这条处罚申诉，申诉会一起判为已通过。
      </p>
    </template>
  </ModalDialog>
</template>
