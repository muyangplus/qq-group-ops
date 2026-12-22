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
import { useGroupScope } from "@/composables/useGroupScope";
import { useTask } from "@/composables/useTask";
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
    const first = groupsAt(MODERATOR_LEVEL)[0] ?? ids[0];
    if (picked || groupFilter.value !== "" || first === undefined) {
      return;
    }
    picked = true;
    groupFilter.value = first;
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
  <section class="card">
    <h1>黑名单</h1>

    <p class="hint">
      本群黑名单只影响该群；全局黑名单影响<b>所有已绑定群</b>。
      写操作与机器人里的 <code>/blacklist</code> 同源：本群要审核员 120、
      全局要平台超管 240；<b>加入本群黑名单会默认同时把人移出本群</b>。
      界面只负责藏按钮 / 禁用，服务端仍会再判一次权限。
    </p>

    <div class="toolbar">
      <span class="field">
        <label for="blacklist-group">群</label>
        <!-- 没有「全部群」：黑名单接口是群维度的，后端不带 group 就回 400 -->
        <GroupSelect
          id="blacklist-group"
          v-model="groupFilter"
          :group-ids="groupIds"
          @change="load"
        />
      </span>
      <button type="button" class="link" :disabled="loading" @click="load">
        刷新
      </button>
    </div>

    <BlacklistAddForm
      :group-id="groupFilter"
      :error="error"
      @opened="notice = ''"
      @added="onChanged"
      @failed="fail"
    />

    <PageFeedback
      :error="error"
      :notice="notice"
      :loading="loading"
      :empty="view === null"
    />

    <template v-if="view">
      <h2 class="section-title">本群黑名单</h2>
      <p class="hint">只影响本群：群成员被拉黑后无法发言 / 入群（按本群规则生效）。</p>
      <p v-if="view.entries.length === 0" class="hint">本群黑名单是空的。</p>
      <BlacklistTable v-else :entries="view.entries" @remove="openRemove" />

      <h2 class="section-title">全局黑名单</h2>
      <p class="hint">影响所有已绑定群（全局默认群口径）。</p>
      <!-- 权限不够时不要显示成空表：空表会让人以为「全局没人被拉黑」 -->
      <p v-if="!view.globalVisible" class="hint">
        全局黑名单只有平台超管可见（需要 240）。
      </p>
      <p v-else-if="view.globalEntries.length === 0" class="hint">
        全局黑名单是空的。
      </p>
      <BlacklistTable v-else :entries="view.globalEntries" @remove="openRemove" />
    </template>

    <!-- 解除：全局那份说清「不再被全局拦截」，本群那份说明官方群拉黑也会一并解除 -->
    <ModalDialog
      :open="removeTarget !== null"
      title="解除黑名单？"
      :busy="removeBusy"
      :error="error"
      confirm-text="确认解除"
      @close="removeTarget = null"
      @confirm="confirmRemove"
    >
      <template v-if="removeTarget">
        <p class="hint">
          目标
          <EntityLabel
            :entity="removeTarget.user"
            :fallback="removeTarget.userId"
            :details="false"
          />
          · 范围
          {{
            removeTarget.scope === "global"
              ? "全局（所有已绑定群）"
              : `本群 ${groupLabel(removeTarget.groupId)}`
          }}
        </p>
        <p v-if="removeTarget.scope === 'global'" class="hint">
          解除后此人不再被全局拦截（这条全局黑名单会被删除）。
        </p>
        <p v-else class="hint">
          解除后此人不再被本群拦截；官方群拉黑也会一并解除。
        </p>
      </template>
    </ModalDialog>
  </section>
</template>
