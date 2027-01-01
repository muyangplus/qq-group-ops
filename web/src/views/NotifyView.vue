<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import { adminApi, type AdminApiNotifyLevelResult, type AdminApiNotifyTopic } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import PopMenu from "@/components/PopMenu.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useTask } from "@/composables/useTask";
import { useSessionStore } from "@/stores/session";
import SubscriptionTable from "@/views/notify/SubscriptionTable.vue";
import { levelLabel, levelOptions } from "@/views/notify/levels";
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

/** 「130（群管理员）」后面补「及以上」；不限就直接说所有人。 */
function levelText(level: number): string {
  return level <= 0 ? "不限" : `${levelLabel(level)}及以上`;
}

function topicLabel(key: string): string {
  return topics.value.find((topic) => topic.topic === key)?.label ?? key;
}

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
  await runSave(async () => {
    applyLevels(await adminApi.setNotifyLevel(change.topic, Number(change.level)));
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
  <section>
    <PageHead title="通知" sub="设置各类通知的接收权限等级。修改后对所有群生效。">
      <button
        type="button"
        class="link"
        :disabled="testing"
        title="仅发送给当前账号，用于检查私信是否正常"
        @click="sendTest"
      >
        {{ testing ? "发送中…" : "发送测试卡片" }}
      </button>
      <RefreshButton :busy="loading" @click="load" />
      <PopMenu v-if="allowed">
        <button type="button" :disabled="saving || loading" @click="confirmingReset = true">
          恢复全部默认门槛
        </button>
      </PopMenu>
      <template #help>
        <p>门槛为<b>全局一套</b>，仅全局超管（240）可修改。</p>
        <p>
          订阅为个人设置，请在机器人中使用 <code>/notify</code> 修改；此处仅供查看，不能代为修改。
        </p>
        <p>
          排查未收到通知的问题时，请先在下方确认该成员是否为「无法接收」，再前往
          <RouterLink to="/deliveries">投递记录</RouterLink>查看失败原因。
        </p>
      </template>
    </PageHead>

    <PageFeedback
      :error="error"
      :notice="notice"
      :loading="loading"
      :empty="topics.length === 0"
      empty-text="暂无话题，推送服务可能未启用。"
    />

    <div v-if="topics.length > 0" class="table-wrap fold">
      <table class="table cards">
        <thead>
          <tr>
            <th>话题</th>
            <th>接收条件</th>
            <th>订阅人数</th>
            <th class="end">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="topic in topics" :key="topic.topic">
            <td data-label="话题">
              <div>
                <div class="strong">{{ topic.label }}</div>
                <div class="muted-text">{{ topic.hint }}</div>
              </div>
            </td>
            <td data-label="接收条件">
              <select
                v-if="editing?.topic === topic.topic"
                v-model="editing.level"
                aria-label="新的门槛"
              >
                <option v-for="level in levelOptions(topic.level)" :key="level" :value="String(level)">
                  {{ levelText(level) }}
                </option>
              </select>
              <div v-else>
                {{ levelText(topic.level) }}
                <div v-if="topic.level !== topic.defaultLevel" class="muted-text">
                  默认是 {{ levelText(topic.defaultLevel) }}
                </div>
              </div>
            </td>
            <td data-label="订阅人数">
              全部群 {{ topic.allScope }} 人，按群订阅 {{ topic.groupScopes }} 条
            </td>
            <td class="ops">
              <div class="row-actions">
                <span v-if="!allowed" class="muted-text">需要全局超管（240）</span>
                <template v-else-if="editing?.topic === topic.topic">
                  <button type="button" :disabled="saving" @click="askSave">保存</button>
                  <button type="button" class="link" @click="cancelEdit">取消</button>
                </template>
                <button v-else type="button" class="link" @click="startEdit(topic)">
                  修改门槛
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <SubscriptionTable
      v-if="allowed"
      :subscriptions="subscriptions"
      :topics="topics"
    />

    <!-- 改门槛的二次确认：改完全群立即生效，值得停一下 -->
    <ModalDialog
      :open="pendingChange !== null"
      title="修改该话题的门槛？"
      confirm-text="确认修改"
      :busy="saving"
      :error="error"
      @confirm="save"
      @close="pendingChange = null"
    >
      <p v-if="pendingChange">
        「{{ topicLabel(pendingChange.topic) }}」改为
        <b>{{ levelText(Number(pendingChange.level)) }}</b>。
      </p>
      <p>对所有群立即生效，自下一条通知起按新门槛发送。</p>
    </ModalDialog>

    <!-- 恢复默认：一次改回全部话题，同样要确认 -->
    <ModalDialog
      :open="confirmingReset"
      title="恢复全部默认门槛？"
      confirm-text="确认恢复"
      :busy="saving"
      :error="error"
      @confirm="resetLevels"
      @close="confirmingReset = false"
    >
      <p><b>所有话题</b>的门槛将恢复为默认值，对所有群立即生效。</p>
    </ModalDialog>
  </section>
</template>
