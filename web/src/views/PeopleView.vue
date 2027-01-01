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
    match.blacklisted ? "在黑名单中" : "",
    match.punishments > 0
      ? `被处罚 ${match.punishments} 次${
          match.activePunishments > 0 ? `（${match.activePunishments} 次仍在生效）` : ""
        }`
      : "",
    match.appeals > 0 ? `申诉 ${match.appeals} 次` : "",
    match.pending > 0 ? "有待审批的入群申请" : "",
  ].filter((part) => part !== "");
  return parts.join("，") || "无处罚记录";
}
</script>

<template>
  <section>
    <PageHead title="成员查询" sub="输入 QQ号或昵称，查看成员的入群申请、处罚、申诉和黑名单记录。">
      <template #help>
        <p>也可输入 <code>#短码</code> 或完整 ID。昵称支持部分匹配；机器人未收到过该成员的发言时，无法按昵称查询。</p>
        <p>
          仅可查询在有权限的群中有记录的成员。如需查看管理员的操作，请在「审计」中按操作人查询。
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
      <button type="submit" :disabled="loading || text.trim() === ''">查询</button>
    </form>

    <PageFeedback
      :error="error"
      :loading="loading"
      :empty="matches === null ? loading : matches.length === 0"
      empty-text="未找到匹配的成员。请更换关键词重试，或该成员在有权限的群中暂无记录。"
    />

    <p v-if="matches === null && !loading && !error" class="placeholder">查询结果将显示在此处。</p>

    <RecordList
      v-if="matches && matches.length > 0"
      v-slot="{ item: match }"
      :items="matches"
      :key-of="(item) => item.userId"
      label="查询结果"
    >
      <RecordRow :user-id="match.userId" :person="match.user">
        <template #text>{{ summary(match) }}</template>
        <template #meta>
          <time :title="formatDateTime(match.lastAt)">最近记录 {{ formatAgo(match.lastAt) }}</time>
        </template>
        <template #actions>
          <RouterLink
            class="link button"
            :to="{ name: 'person', params: { userId: match.userId } }"
          >
            查看记录
          </RouterLink>
        </template>
      </RecordRow>
    </RecordList>
    <p v-if="matches && matches.length >= 20" class="hint mt-3">
      仅显示最接近的 20 个结果，请输入更具体的内容以缩小范围。
    </p>
  </section>
</template>
