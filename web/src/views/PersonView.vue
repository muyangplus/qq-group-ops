<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from "vue";
import { RouterLink } from "vue-router";

import {
  adminApi,
  type AdminApiAppealItem,
  type AdminApiPendingItem,
  type AdminApiPersonView,
} from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import PersonAvatar from "@/components/PersonAvatar.vue";
import RecordList from "@/components/RecordList.vue";
import RecordRow from "@/components/RecordRow.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import StatusBadge from "@/components/StatusBadge.vue";
import { useTask } from "@/composables/useTask";
import { auditActionText } from "@/lib/auditAction";
import { readableActions } from "@/lib/duration";
import { isEmptyGroupRef } from "@/lib/entity";
import { formatAgo, formatClock, formatDateTime } from "@/lib/format";
import AppealActions from "@/views/appeals/AppealActions.vue";
import AppealDecision from "@/views/appeals/AppealDecision.vue";
import { holdText } from "@/views/appeals/holdText";
import BlacklistPerson from "@/views/blacklist/BlacklistPerson.vue";
import BlacklistRemoval from "@/views/blacklist/BlacklistRemoval.vue";
import BlacklistTable from "@/views/blacklist/BlacklistTable.vue";
import JoinActions from "@/views/pending/JoinActions.vue";
import JoinDecision from "@/views/pending/JoinDecision.vue";
import LeftBefore from "@/views/pending/LeftBefore.vue";
import ListCheck from "@/views/pending/ListCheck.vue";
import PunishmentList from "@/views/punishments/PunishmentList.vue";

/**
 * 一个人的全部记录：等处理的申请和申诉在最前，然后是黑名单、处罚、相关操作。
 *
 * 每条能做的事和各自的页面一样（同一批组件，照样二次确认），做完当场刷新。
 */
const props = defineProps<{ userId: string }>();

const view = ref<AdminApiPersonView | null>(null);
const error = ref("");
const notice = ref("");
const { pending: loading, run } = useTask(fail);

function fail(text: string): void {
  error.value = text;
}

async function load(): Promise<void> {
  const userId = props.userId;
  await run(async () => {
    const result = await adminApi.person(userId);
    if (userId === props.userId) {
      view.value = result;
      error.value = "";
    }
  });
}

watch(
  () => props.userId,
  () => {
    view.value = null;
    error.value = notice.value = "";
    void load();
  },
  { immediate: true },
);

async function onDone(message: string): Promise<void> {
  notice.value = message;
  error.value = "";
  await load();
}

const join = useTemplateRef<InstanceType<typeof JoinDecision>>("join");
const appeal = useTemplateRef<InstanceType<typeof AppealDecision>>("appeal");
const removal = useTemplateRef<InstanceType<typeof BlacklistRemoval>>("removal");

const summary = computed((): string[] => {
  const person = view.value;
  if (person === null) {
    return [];
  }
  const active = person.punishments.filter((item) => item.status === "active").length;
  return [
    person.punishments.length === 0
      ? "没有被处罚过"
      : `被处罚 ${person.punishments.length} 次${active > 0 ? `，${active} 次还在生效` : "，都已解除"}`,
    person.blacklist.length > 0 ? "在黑名单里" : "",
    person.appeals.length > 0 ? `申诉 ${person.appeals.length} 次` : "",
  ].filter((part) => part !== "");
});

/** 他最近在哪个群有记录：等审批的申请最要紧，其次是处罚和申诉。 */
const recentGroup = computed(
  () =>
    view.value?.pending[0]?.groupId ??
    view.value?.punishments[0]?.groupId ??
    view.value?.appeals[0]?.groupId,
);

/** 带去审计页的写法：有 QQ号就用它，好认；没有就用完整 id。 */
const prefill = computed(() => view.value?.user.externalId ?? props.userId);

function appealText(item: AdminApiAppealItem): string {
  const about = item.punishment
    ? `针对「${readableActions(item.punishment.actions)}」（${item.punishment.ruleReason || "没有写原因"}）`
    : "";
  return [item.reason || "没有填写理由", about].filter((part) => part !== "").join("，");
}

function joinText(item: AdminApiPendingItem): string {
  return item.reason || "没有填写理由";
}
</script>

<template>
  <section>
    <PageHead title="个人记录">
      <RouterLink class="link button" :to="{ name: 'people' }">查别人</RouterLink>
      <RefreshButton :busy="loading" @click="load" />
    </PageHead>

    <PageFeedback :error="error" :notice="notice" :loading="loading" :empty="view === null" />

    <template v-if="view">
      <div class="panel pad flex flex-wrap items-center gap-4">
        <PersonAvatar :id="view.userId" :entity="view.user" class="!h-14 !w-14 !text-[21px]" />
        <div class="min-w-0 flex-1">
          <EntityLabel class="text-[20px] font-bold" :entity="view.user" :fallback="view.userId" />
          <ul class="chips mt-1.5">
            <li v-for="part in summary" :key="part" class="chip">{{ part }}</li>
          </ul>
        </div>
        <BlacklistPerson
          v-if="!view.blacklist.some((entry) => entry.scope === 'global')"
          :user-id="view.userId"
          :person="view.user"
          :recent-group="recentGroup"
          :blocked-groups="view.blacklist.map((entry) => entry.groupId ?? '')"
          :error="error"
          @done="onDone"
          @failed="fail"
        />
      </div>

      <template v-if="view.pending.length > 0">
        <h2 class="section-title">等审批的入群申请</h2>
        <RecordList
          v-slot="{ item }"
          :items="view.pending"
          :key-of="(entry) => entry.requestId"
          label="入群申请"
        >
          <RecordRow :link="false" :user-id="item.userId" :person="item.applicant">
            <ListCheck :check="item.listCheck" />
            <LeftBefore :left="item.left" />
            <template #text>{{ joinText(item) }}</template>
            <template #meta>
              <span>群 <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" /></span>
              <time :title="formatDateTime(item.createdAt)">{{ formatAgo(item.createdAt) }}</time>
            </template>
            <template #actions>
              <JoinActions
                :item="item"
                @approve="join?.approve(item)"
                @reject="join?.reject(item)"
              />
            </template>
          </RecordRow>
        </RecordList>
      </template>

      <template v-if="view.appeals.length > 0">
        <h2 class="section-title">申诉</h2>
        <RecordList
          v-slot="{ item }"
          :items="view.appeals"
          :key-of="(entry) => entry.appealId"
          label="申诉"
        >
          <RecordRow :link="false" :user-id="item.userId" :person="item.appellant">
            <StatusBadge kind="appeal" :value="item.status" />
            <template #text>{{ appealText(item) }}</template>
            <template #meta>
              <span>群 <EntityLabel :entity="item.group" :fallback="item.groupId" :details="false" /></span>
              <span v-if="item.status === 'pending'" :class="{ error: item.overdue }">{{ holdText(item) }}</span>
              <time v-else :title="formatDateTime(item.createdAt)">{{ formatAgo(item.createdAt) }}</time>
            </template>
            <template #actions>
              <AppealActions
                v-if="item.status === 'pending'"
                :item="item"
                @approve="appeal?.approve(item)"
                @reject="appeal?.reject(item)"
              />
            </template>
          </RecordRow>
        </RecordList>
      </template>

      <template v-if="view.blacklist.length > 0">
        <h2 class="section-title">黑名单</h2>
        <BlacklistTable
          :entries="view.blacklist"
          show-scope
          @remove="(entry) => { notice = ''; removal?.open(entry); }"
        />
      </template>

      <h2 class="section-title">
        处罚 <span class="hint">{{ view.punishments.length }} 次</span>
      </h2>
      <PunishmentList
        v-if="view.punishments.length > 0"
        :items="view.punishments"
        :error="error"
        @opened="notice = ''"
        @done="onDone"
        @failed="fail"
      />
      <p v-else class="panel placeholder">没有被处罚过。</p>

      <template v-if="view.audit.length > 0">
        <h2 class="section-title">
          相关操作
          <RouterLink
            v-if="view.auditTotal > view.audit.length"
            class="text-[14px] font-normal"
            :to="{ name: 'audit', query: { target: prefill } }"
          >
            全部 {{ view.auditTotal }} 条
          </RouterLink>
        </h2>
        <RecordList
          v-slot="{ item: record }"
          :items="view.audit"
          :key-of="(entry) => entry.recordId"
          :date-of="(entry) => entry.createdAt"
          label="操作记录"
          compact
        >
          <RecordRow :link="false" :user-id="record.actorId" :person="record.actor">
            <span :title="record.action">{{ auditActionText(record.action) }}</span>
            <StatusBadge v-if="record.status === 'rejected'" kind="audit" :value="record.status" />
            <template v-if="record.reason" #text>{{ record.reason }}</template>
            <template #meta>
              <span v-if="isEmptyGroupRef(record.group)">平台全局</span>
              <span v-else>
                群 <EntityLabel :entity="record.group" :fallback="record.groupId" :details="false" />
              </span>
              <time :title="formatDateTime(record.createdAt)">{{ formatClock(record.createdAt) }}</time>
            </template>
          </RecordRow>
        </RecordList>
      </template>

      <p v-if="!view.globalBlacklistVisible" class="hint mt-3">
        这里只有你管的群里的记录；全局黑名单只有平台超管看得到。
      </p>
    </template>

    <JoinDecision ref="join" :error="error" @done="onDone" @failed="fail" />
    <AppealDecision ref="appeal" :error="error" @done="onDone" @failed="fail" />
    <BlacklistRemoval ref="removal" :error="error" @done="onDone" @failed="fail" />
  </section>
</template>
