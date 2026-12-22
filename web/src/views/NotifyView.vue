<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { adminApi, type AdminApiNotifyLevelResult, type AdminApiNotifyTopic } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import { useTask } from "@/composables/useTask";
import { useSessionStore } from "@/stores/session";
import SubscriptionTable from "@/views/notify/SubscriptionTable.vue";
import { levelLabel } from "@/views/notify/levels";
import { useSubscriptions } from "@/views/notify/useSubscriptions";

/**
 * 通知（P2 + 收尾批次）：话题门槛 + 测试推送 + **订阅关系只读**。
 *
 * 四条口径（与指令层 `/notify` 一致）：
 * - **门槛是全局一套**（`__default__.notifyTopicLevels`），改一次所有群生效，所以只有平台超管
 *   （240）能改 —— 服务端也会再判一次；
 * - 数值：`-1` = 不限 · `110` 群成员 / `120` 审核员 / `130` 群管理员 / `140` 本群超管 ·
 *   `210`–`240` 平台档（机器人卡片里的说明与这里同一份口径）；合法性由服务端判（同一套错误文案）；
 * - **订阅是个人偏好**（每人订哪些话题、按群还是全部群），仍在机器人里用 `/notify` 改；
 *   后台给「订了多少人」的计数，外加一张**只读**的订阅关系表（谁订了什么、现在够不够门槛）；
 * - 「订阅了却收不到」= 角色掉到门槛以下（活动通知的「全部群」还要求先绑 QQ 号）——
 *   判据与推送**同一份**（`checkTopicReach`），所以这一页能直接回答「我说了怎么没通知」。
 */
const session = useSessionStore();
const allowed = computed(() => session.isSuperAdmin);

const topics = ref<AdminApiNotifyTopic[]>([]);
const subscriptions = useSubscriptions();
const error = ref("");
const notice = ref("");

function fail(text: string): void {
  error.value = text;
}

const { pending: loading, run: runLoad } = useTask(fail);

async function load(): Promise<void> {
  await runLoad(async () => {
    topics.value = await adminApi.notifyTopics();
    error.value = "";
  });
}

onMounted(async () => {
  await load();
  await subscriptions.load(1);
});

// —— 改门槛
/** 正在编辑的话题与输入值（还没提交）。 */
const editing = ref<{ topic: string; level: string } | null>(null);
/** 待确认的改动（弹窗期间保持，确认后才发请求）。 */
const pendingChange = ref<{ topic: string; level: string } | null>(null);
/** 「恢复默认门槛」的确认弹窗。 */
const confirmingReset = ref(false);
const { pending: saving, run: runSave } = useTask(fail);

function startEdit(topic: AdminApiNotifyTopic): void {
  editing.value = { topic: topic.topic, level: String(topic.level) };
  notice.value = "";
  error.value = "";
}

function cancelEdit(): void {
  editing.value = null;
}

/** 点「保存」先弹二次确认：门槛改完全群立即生效，值得停一下。 */
function askSave(): void {
  if (!editing.value) {
    return;
  }
  pendingChange.value = { ...editing.value };
}

/** 回执带全部话题的新状态：整体替换，不再拉一次。 */
function applyLevels(result: AdminApiNotifyLevelResult): void {
  topics.value = result.topics;
  notice.value = result.message;
  error.value = "";
  editing.value = null;
}

async function save(): Promise<void> {
  const change = pendingChange.value;
  if (!change) {
    return;
  }
  const level = Number.parseInt(change.level.trim(), 10);
  if (Number.isNaN(level)) {
    fail("门槛要写整数（-1 = 不限、110–140 群内档、210–240 平台档）。");
    pendingChange.value = null;
    return;
  }
  await runSave(async () => {
    applyLevels(await adminApi.setNotifyLevel(change.topic, level));
  });
  pendingChange.value = null;
}

async function resetLevels(): Promise<void> {
  await runSave(async () => {
    applyLevels(await adminApi.resetNotifyLevels());
  });
  confirmingReset.value = false;
}

// —— 测试推送
const { pending: testing, run: runTest } = useTask(fail);

/** 测试卡只发给自己：测的是私聊通道，不打扰任何人。 */
async function sendTest(): Promise<void> {
  await runTest(async () => {
    const { result } = await adminApi.sendNotifyTest();
    if (result.ok) {
      notice.value = result.message;
      error.value = "";
    } else {
      fail(result.message);
    }
  });
}
</script>

<template>
  <section class="card">
    <h1>通知</h1>

    <p class="hint">
      话题门槛是<b>全局一套</b>（改一次所有群生效），只有平台超管能改；
      <b>订阅</b>是每个人自己的偏好，请在机器人里用 <code>/notify</code> 改 ——
      后台只<b>看</b>订阅关系（下面那张只读表）与「订了多少人」的计数，不替别人改。
      推送为什么没到？先看下面「已订阅但收不到」的人，再看「投递」页的失败原因。
    </p>

    <PageFeedback
      :error="error"
      :notice="notice"
      :loading="loading"
      :empty="topics.length === 0"
      empty-text="没有可展示的话题（推送服务可能未启用）。"
    />

    <div v-if="topics.length > 0" class="table-wrap">
      <table class="table cards">
        <thead>
          <tr>
            <th>话题</th>
            <th>当前门槛</th>
            <th>默认门槛</th>
            <th>订阅</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="topic in topics" :key="topic.topic">
            <td data-label="话题">
              <div>{{ topic.label }}</div>
              <div class="hint">{{ topic.hint }}</div>
            </td>
            <td data-label="当前门槛">
              <input
                v-if="editing?.topic === topic.topic"
                v-model="editing.level"
                type="text"
                size="6"
              />
              <template v-else>{{ levelLabel(topic.level) }}</template>
            </td>
            <td data-label="默认门槛" class="hint">{{ levelLabel(topic.defaultLevel) }}</td>
            <td data-label="订阅" class="hint">
              全部群 {{ topic.allScope }} 人 · 按群 {{ topic.groupScopes }} 条
            </td>
            <td data-label="操作">
              <div class="row-actions">
                <template v-if="!allowed">
                  <span class="hint">需要平台超管（240）</span>
                </template>
                <template v-else-if="editing?.topic === topic.topic">
                  <button type="button" :disabled="saving" @click="askSave">
                    保存
                  </button>
                  <button type="button" class="link" @click="cancelEdit">取消</button>
                </template>
                <template v-else>
                  <button type="button" class="link" @click="startEdit(topic)">
                    改门槛
                  </button>
                </template>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-if="editing" class="hint">
      数值：<code>-1</code> = 不限 · <code>110</code> 群成员 · <code>120</code> 审核员 ·
      <code>130</code> 群管理员 · <code>140</code> 本群超管 · <code>210</code>–<code>240</code> 平台档。
    </p>

    <div class="toolbar">
      <button
        type="button"
        class="link"
        :disabled="testing"
        title="只发给你自己：测私聊推送通道是否通"
        @click="sendTest"
      >
        {{ testing ? "发送中…" : "给我发一张测试卡" }}
      </button>
      <button
        v-if="allowed"
        type="button"
        class="link"
        :disabled="saving || loading"
        title="所有话题门槛恢复默认值"
        @click="confirmingReset = true"
      >
        恢复默认门槛
      </button>
      <button type="button" class="link" :disabled="loading" @click="load">
        刷新
      </button>
    </div>

    <SubscriptionTable
      v-if="allowed"
      :subscriptions="subscriptions"
      :topics="topics"
    />

    <!-- 改门槛的二次确认：改完全群立即生效，值得停一下 -->
    <ModalDialog
      :open="pendingChange !== null"
      title="确认改门槛？"
      confirm-text="确认修改"
      :busy="saving"
      :error="error"
      @confirm="save"
      @close="pendingChange = null"
    >
      <p>
        话题门槛是<b>全局一套</b>：改完<b>所有群立即生效</b>，从下一条通知起按新门槛决定谁收得到。
      </p>
      <p v-if="pendingChange" class="hint">
        <code>{{ pendingChange.topic }}</code> →
        <code>{{ pendingChange.level }}</code>
      </p>
    </ModalDialog>

    <!-- 恢复默认：一次改回全部话题，同样要确认 -->
    <ModalDialog
      :open="confirmingReset"
      title="恢复默认门槛？"
      confirm-text="确认恢复"
      :busy="saving"
      :error="error"
      @confirm="resetLevels"
      @close="confirmingReset = false"
    >
      <p>
        会把<b>所有话题</b>的门槛改回<b>内置默认值</b>（也就是「默认门槛」那一列），
        同样立即对全局生效。
      </p>
    </ModalDialog>
  </section>
</template>
