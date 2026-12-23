<script setup lang="ts">
import { computed, ref, watch } from "vue";

import {
  adminApi,
  type AdminApiRuleTryJoinResult,
  type AdminApiRuleTryMessageResult,
} from "@/api/admin";
import SegmentTabs from "@/components/SegmentTabs.vue";
import { useTask } from "@/composables/useTask";
import { WEEKDAYS } from "@/views/rules/ruleSchedule";
import type { RulesPage } from "@/views/rules/useRulesPage";

/** 试一试：用已经保存的规则判断一句话或一条入群回答，只看结果，什么都不会发生。 */
const props = defineProps<{ page: RulesPage }>();

const KINDS = [
  { value: "message", label: "群消息" },
  { value: "join", label: "入群回答" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

const kind = ref<Kind>("message");
const text = ref("");
const newcomer = ref(false);
const offenses = ref(0);
const useTime = ref(false);
const day = ref(new Date().getDay());
const time = ref("23:30");

const message = ref<AdminApiRuleTryMessageResult | null>(null);
const join = ref<AdminApiRuleTryJoinResult | null>(null);

const usesNewcomer = computed(() => Number(props.page.valueOf("adNewcomerDays") ?? 0) > 0);
const usesOffenses = computed(() => props.page.valueOf("escalationEnabled") === true);

/** 条件变了，旧结果就对不上了。 */
watch([kind, text, newcomer, offenses, useTime, day, time, () => props.page.groupId], () => {
  message.value = null;
  join.value = null;
});

const { pending: busy, run } = useTask((error) => props.page.fail(error));

async function submit(): Promise<void> {
  const input = {
    text: text.value,
    ...(useTime.value ? { day: day.value, time: time.value } : {}),
  };
  const group = props.page.groupId;
  await run(async () => {
    props.page.clearError();
    if (kind.value === "join") {
      join.value = await adminApi.tryRuleJoin(group, input);
    } else {
      message.value = await adminApi.tryRuleMessage(group, {
        ...input,
        newcomer: newcomer.value,
        offenses: offenses.value,
      });
    }
  });
}

const headline = computed((): { text: string; tone: string } | null => {
  if (message.value) {
    switch (message.value.outcome) {
      case "pass":
        return { text: "不处理", tone: "good" };
      case "review":
        return { text: "拿不准：不处罚，只在审计里记一条", tone: "warn" };
      case "punish":
        return { text: `会处理：${message.value.handling}`, tone: "bad" };
    }
  }
  switch (join.value?.action) {
    case "approve":
      return { text: "自动通过", tone: "good" };
    case "reject":
      return { text: "自动拒绝", tone: "bad" };
    case "manual":
      return { text: "转人工审批", tone: "warn" };
    default:
      return null;
  }
});
const result = computed(() => message.value ?? join.value);
</script>

<template>
  <section v-if="page.view" class="panel pad">
    <h2 class="panel-title">试一试</h2>
    <p class="hint">
      按已经保存的规则、当作普通成员来判断。不会真的处罚、发消息或审批，输入的内容也不保存。
    </p>
    <form class="try" @submit.prevent="submit">
      <SegmentTabs v-model="kind" :options="KINDS" label="试什么" />
      <textarea
        id="rule-try-text"
        v-model="text"
        rows="3"
        maxlength="5000"
        :aria-label="kind === 'join' ? '入群回答' : '群消息'"
        :placeholder="kind === 'join' ? '像申请人那样填写入群回答' : '输入一句要发到群里的话'"
      />
      <div class="try-options">
        <label class="checkbox">
          <input v-model="useTime" type="checkbox" />
          指定时间
        </label>
        <template v-if="useTime">
          <select v-model="day" class="!w-auto" aria-label="星期几">
            <option v-for="item in WEEKDAYS" :key="item.value" :value="item.value">
              {{ item.label }}
            </option>
          </select>
          <input v-model="time" class="!w-auto" type="time" aria-label="几点" required />
        </template>
        <template v-if="kind === 'message'">
          <label v-if="usesNewcomer" class="checkbox">
            <input v-model="newcomer" type="checkbox" />
            当作刚进群的人
          </label>
          <label v-if="usesOffenses" class="try-offenses">
            之前违规过
            <select v-model="offenses" class="!w-auto" aria-label="之前违规过几次">
              <option v-for="count in 7" :key="count" :value="count - 1">{{ count - 1 }} 次</option>
            </select>
          </label>
        </template>
        <button type="submit" :disabled="busy || (kind === 'message' && text.trim() === '')">
          看结果
        </button>
      </div>
    </form>

    <div v-if="headline && result" id="rule-try-result" class="try-result" :class="headline.tone" role="status">
      <p class="strong">{{ headline.text }}</p>
      <ul>
        <li v-for="reason in result.reasons" :key="reason">{{ reason }}</li>
      </ul>
      <template v-if="join">
        <p v-if="join.recognized.length > 0">
          认出来的：{{ join.recognized.map((item) => `${item.label} ${item.value}`).join("，") }}
        </p>
        <p v-if="join.missing.length > 0">不符合要求的：{{ join.missing.join("、") }}</p>
        <p v-if="join.rejectReason">发给申请人的理由：{{ join.rejectReason }}</p>
        <p class="hint">黑名单里的人不管怎么回答都会被拒绝，这里不检查。</p>
      </template>
      <p v-for="note in message?.notes ?? []" :key="note" class="hint">{{ note }}</p>
      <p v-if="result.schedule" class="hint">用的是「{{ result.schedule }}」时段的规则。</p>
    </div>
  </section>
</template>

<style scoped>
.try {
  display: grid;
  gap: 12px;
  max-width: 720px;
  margin-top: 14px;
  justify-items: start;
}

.try-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
}

.try-offenses {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.try-result {
  display: grid;
  gap: 6px;
  max-width: 720px;
  margin-top: 16px;
  padding: 14px 18px;
  border-radius: min(var(--radius), 16px);
  background: var(--ok-soft);
  animation: rise 0.2s var(--ease);
}

.try-result.warn {
  background: var(--warning-soft);
}

.try-result.bad {
  background: var(--danger-soft);
}

.try-result p,
.try-result ul {
  margin: 0;
}

.try-result ul {
  padding-left: 1.2em;
  list-style: disc;
}
</style>
