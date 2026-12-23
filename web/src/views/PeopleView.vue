<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { RouterLink, useRouter } from "vue-router";

import { adminApi, type AdminApiPersonMatch } from "@/api/admin";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RecordList from "@/components/RecordList.vue";
import RecordRow from "@/components/RecordRow.vue";
import { useTask } from "@/composables/useTask";
import { formatAgo, formatDateTime } from "@/lib/format";

/**
 * 查人：输 QQ号、昵称或 `#短码`，找到后进他的记录页；只有一个人对得上就直接进。
 *
 * 只在登录者够审核员（120）的群里找。搜索词写在地址里，从记录页退回来结果还在。
 */
const props = defineProps<{ q: string }>();

const router = useRouter();

const text = ref(props.q);
const matches = ref<AdminApiPersonMatch[] | null>(null);
const error = ref("");
const { pending: loading, run } = useTask((reason) => (error.value = reason));

const input = ref<HTMLInputElement | null>(null);
onMounted(() => input.value?.focus());

async function find(jump: boolean, replace = false): Promise<void> {
  const q = props.q;
  error.value = "";
  if (q === "") {
    matches.value = null;
    return;
  }
  await run(async () => {
    const { items } = await adminApi.people(q);
    if (q !== props.q) {
      return;
    }
    matches.value = items;
    if (jump && items.length === 1) {
      await router.push({ name: "person", params: { userId: items[0]!.userId }, replace });
    }
  });
}

/** 从「快速跳转」过来的：替换掉这一页，后退直接回到原来的地方。 */
const direct = (window.history.state as { jump?: boolean } | null)?.jump === true;

/** 地址变了就查；第一次进来（含从记录页退回）不自动跳，不然退不出来。 */
watch(
  () => props.q,
  (q, before) => {
    text.value = q;
    void find((before !== undefined || direct) && q !== "", direct && before === undefined);
  },
  { immediate: true },
);

function submit(): void {
  const q = text.value.trim();
  if (q === "") {
    return;
  }
  if (q === props.q) {
    void find(true);
  } else {
    void router.push({ name: "people", query: { q } });
  }
}

function summary(match: AdminApiPersonMatch): string {
  const parts = [
    match.blacklisted ? "在黑名单里" : "",
    match.punishments > 0
      ? `被处罚 ${match.punishments} 次${
          match.activePunishments > 0 ? `（${match.activePunishments} 次还在生效）` : ""
        }`
      : "",
    match.appeals > 0 ? `申诉 ${match.appeals} 次` : "",
    match.pending > 0 ? "有入群申请等审批" : "",
  ].filter((part) => part !== "");
  return parts.join("，") || "没有被处罚过";
}
</script>

<template>
  <section>
    <PageHead title="查人" sub="输入 QQ号或昵称，看这个人的入群申请、处罚、申诉和黑名单。">
      <template #help>
        <p>也可以输 <code>#短码</code> 或完整 ID。昵称只要写一部分；机器人没见过这个人发言时查不到昵称。</p>
        <p>
          只查得到在你管的群里有过记录的人。想看某个管理员做过什么，去「审计」按操作人查。
        </p>
      </template>
    </PageHead>

    <form class="filters" role="search" @submit.prevent="submit">
      <input
        id="people-query"
        ref="input"
        v-model="text"
        type="search"
        class="min-w-0 max-w-[420px] flex-1"
        aria-label="QQ号、昵称或短码"
        placeholder="QQ号、昵称或 #短码"
      />
      <button type="submit" :disabled="loading || text.trim() === ''">查找</button>
    </form>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="matches === null ? loading : matches.length === 0"
      empty-text="没找到。换个写法试试，或者这个人在你管的群里还没有过记录。"
    />

    <p v-if="matches === null && !loading && !error" class="placeholder">查到的人会列在这里。</p>

    <RecordList
      v-if="matches && matches.length > 0"
      v-slot="{ item: match }"
      :items="matches"
      :key-of="(item) => item.userId"
      label="找到的人"
    >
      <RecordRow :user-id="match.userId" :person="match.user">
        <template #text>{{ summary(match) }}</template>
        <template #meta>
          <time :title="formatDateTime(match.lastAt)">最近一条 {{ formatAgo(match.lastAt) }}</time>
        </template>
        <template #actions>
          <RouterLink
            class="link button"
            :to="{ name: 'person', params: { userId: match.userId } }"
          >
            看记录
          </RouterLink>
        </template>
      </RecordRow>
    </RecordList>
    <p v-if="matches && matches.length >= 20" class="hint mt-3">
      只列了最接近的 20 个，写得再具体一点能找得更准。
    </p>
  </section>
</template>
