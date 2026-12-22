<script setup lang="ts">
import { ref, watch } from "vue";

import {
  adminApi,
  type AdminApiBlacklistEntry,
  type AdminApiBlacklistView,
} from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import { useGroupScope } from "@/composables/useGroupScope";
import { useTask } from "@/composables/useTask";
import { useScopeStore } from "@/stores/scope";
import { MODERATOR_LEVEL } from "@/stores/session";
import BlacklistAddForm from "@/views/blacklist/BlacklistAddForm.vue";
import BlacklistTable from "@/views/blacklist/BlacklistTable.vue";

/**
 * 黑名单（列表 + 加入 / 解除）。
 *
 * 与处罚不同，**黑名单是严格的群维度**（后端不带 `?group=` 直接 400）：
 * 所以群下拉没有「全部群」这一项，超管也得先选一个群。
 *
 * 返回体里有本群一组 + 全局一组；全局那组只有平台 240 拿得到，拿不到时
 * `globalVisible === false` —— 界面要说明「权限不够」，不能把空数组显示成「全局没人」。
 *
 * 写操作与机器人里的 `/blacklist` 同源：本群要审核员 120、全局要平台超管 240，
 * 且**加入本群黑名单默认同时把人移出本群**；界面只负责藏按钮 / 禁用，服务端仍会 403。
 */
const { groupIds, groupsAt, groupLabel } = useGroupScope();
const scope = useScopeStore();

const view = ref<AdminApiBlacklistView | null>(null);
const groupFilter = ref("");
const error = ref("");
/** 写操作成功回执（加入 / 解除）。 */
const notice = ref("");

function fail(text: string): void {
  error.value = text;
}

const { pending: loading, run: runLoad } = useTask(fail);

async function load(): Promise<void> {
  if (groupFilter.value === "") {
    // 还没选群（权限画像刚回来 / 没有任何群）：不发请求，与其等服务端回 400 不如自己先说清
    error.value = "请先选择一个群：黑名单是群维度的，没有「全部群」。";
    view.value = null;
    return;
  }
  await runLoad(async () => {
    view.value = await adminApi.blacklist(groupFilter.value);
    error.value = "";
  });
}

/**
 * 默认选中第一个自己够审核员（120）的群：非超管没有别的选择，
 * 超管也总得选一个（所以这里不为超管留「全部群」）。
 *
 * 权限画像由路由守卫先 `load()` 完，所以 `immediate` 这一次基本就拿得到群；
 * 万一画像来得晚（直接进页面且守卫还没跑完），watch 再补一次。
 */
let picked = false;
watch(
  groupIds,
  (ids) => {
    const fallback = groupsAt(MODERATOR_LEVEL)[0] ?? ids[0];
    if (picked || groupFilter.value !== "" || fallback === undefined) {
      return;
    }
    picked = true;
    groupFilter.value = scope.initial(ids, fallback);
    void load();
  },
  { immediate: true },
);

/** 加入 / 解除成功：照实显示后端的回执（带「已踢出 N 个群」的口径），再刷新列表。 */
async function onChanged(message: string): Promise<void> {
  notice.value = message;
  error.value = "";
  await load();
}

/** 正在二次确认解除的那条（`null` = 没有弹窗）；范围取条目自己的 `scope`。 */
const removeTarget = ref<AdminApiBlacklistEntry | null>(null);
const { pending: removeBusy, run: runRemove } = useTask(fail);

function openRemove(entry: AdminApiBlacklistEntry): void {
  notice.value = "";
  removeTarget.value = entry;
}

async function confirmRemove(): Promise<void> {
  const entry = removeTarget.value;
  if (entry === null) {
    return;
  }
  await runRemove(async () => {
    const response = await adminApi.removeBlacklist({
      scope: entry.scope,
      // 解除全局不带群；解除本群必须带这条记录所属的群
      group: entry.scope === "group" ? entry.groupId : undefined,
      userId: entry.userId,
    });
    removeTarget.value = null;
    await onChanged(response.result.message);
  });
}
</script>

<template>
  <section>
    <PageHead title="黑名单" sub="进了名单的人不能再入群或发言。加入时会同时把人移出群。">
      <!-- 没有「全部群」：黑名单接口是群维度的，后端不带 group 就回 400 -->
      <GroupSelect
        id="blacklist-group"
        v-model="groupFilter"
        :group-ids="groupIds"
        @change="load"
      />
      <button type="button" class="link" :disabled="loading" @click="load">刷新</button>
      <template #help>
        <p>本群名单只管所选的群；全局名单管<b>所有已绑定群</b>。</p>
        <p>
          和在机器人里发 <code>/blacklist</code> 效果一样。改本群名单需要审核员（120），
          改全局名单需要平台超管（240）。
        </p>
      </template>
    </PageHead>

    <PageFeedback
      :error="error"
      :notice="notice"
      :loading="loading"
      :empty="view === null"
    />

    <BlacklistAddForm
      :group-id="groupFilter"
      :error="error"
      @opened="notice = ''"
      @added="onChanged"
      @failed="fail"
    />

    <template v-if="view">
      <h2 class="section-title">
        本群名单 <span class="hint">{{ view.entries.length }} 人</span>
      </h2>
      <p v-if="view.entries.length === 0" class="panel placeholder">这个群的黑名单是空的。</p>
      <BlacklistTable v-else :entries="view.entries" @remove="openRemove" />

      <h2 class="section-title">
        全局名单
        <span v-if="view.globalVisible" class="hint">{{ view.globalEntries.length }} 人</span>
      </h2>
      <!-- 权限不够时不要显示成空表：空表会让人以为「全局没人被拉黑」 -->
      <p v-if="!view.globalVisible" class="panel placeholder">
        全局黑名单只有平台超管可见（需要 240）。
      </p>
      <p v-else-if="view.globalEntries.length === 0" class="panel placeholder">
        全局黑名单是空的。
      </p>
      <BlacklistTable v-else :entries="view.globalEntries" @remove="openRemove" />
    </template>

    <ModalDialog
      :open="removeTarget !== null"
      :title="removeTarget?.scope === 'global' ? '移出全局黑名单？' : '移出本群黑名单？'"
      :busy="removeBusy"
      :error="error"
      confirm-text="确认解除"
      @close="removeTarget = null"
      @confirm="confirmRemove"
    >
      <template v-if="removeTarget">
        <p>
          <EntityLabel
            class="strong"
            :entity="removeTarget.user"
            :fallback="removeTarget.userId"
            :details="false"
          />
          {{
            removeTarget.scope === "global"
              ? "可以重新申请加入所有已绑定群。"
              : `可以重新申请加入群 ${groupLabel(removeTarget.groupId)}。`
          }}
        </p>
        <p>只是不再拦截，<b>不会自动把人拉回群</b>。</p>
      </template>
    </ModalDialog>
  </section>
</template>
