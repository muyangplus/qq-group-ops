<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiEnvItem,
  type AdminApiSettingItem,
  type AdminApiSettingsView,
} from "@/api/admin";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useTask } from "@/composables/useTask";
import { useSessionStore } from "@/stores/session";

/**
 * 配置页（E2-f）：**可改的只有既有的热改项**（机器人 `/config` 用的同一套存储，
 * 改完立即生效并写审计）；`.env` 里留守的**核心项**只读展示（ADR-0066 之后热改项不再从
 * `.env` 读，所以它只出现在「可改项」那段，不会两段同时出现）。
 *
 * 密钥类（`*_SECRET` / `*_TOKEN` / `*_PASSWORD` / `*_KEY`）服务端**不回传值**，
 * 这里只显示「已配置 / 未配置」—— 把线上密钥送进浏览器没有任何好处。
 *
 * 平台级配置，服务端要**平台超管 240**，所以非超管连请求都不发。
 */
const session = useSessionStore();
const view = ref<AdminApiSettingsView | null>(null);
const error = ref("");
const notice = ref("");
/** 正在编辑的项（key）与它当前的输入值。 */
const editingKey = ref("");
const draft = ref("");

function fail(text: string): void {
  error.value = text;
}

const { pending: loading, run: runLoad } = useTask(fail);
/** 校验失败（400）的中文原因直接给用户看：后端就是按展示文案写的。 */
const { pending: saving, run: runSave } = useTask(fail);

const allowed = computed(() => session.isSuperAdmin);
const envItems = computed(() => view.value?.env ?? []);

async function load(): Promise<void> {
  if (!allowed.value) {
    return;
  }
  await runLoad(async () => {
    view.value = await adminApi.settings();
    error.value = "";
  });
}

/** 从别的页点「去打开」过来：地址里带着是哪一项，滚过去并标出来。 */
const wanted = decodeURIComponent(window.location.hash.slice(1));

onMounted(async () => {
  await load();
  if (wanted) {
    await nextTick();
    document.getElementById(wanted)?.scrollIntoView?.({ block: "center" });
  }
});

function startEdit(item: AdminApiSettingItem): void {
  editingKey.value = item.key;
  draft.value = String(item.value);
  notice.value = "";
  error.value = "";
}

/** 下拉选项；现在的值已经不在可选范围里时也列出来，免得下拉框显示空白。 */
function choicesOf(item: AdminApiSettingItem): Array<{ value: string; label: string }> {
  const choices = item.choices ?? [];
  const value = String(item.value);
  return choices.some((choice) => choice.value === value)
    ? choices
    : [...choices, { value, label: `${value}（已失效）` }];
}

function cancelEdit(): void {
  editingKey.value = "";
  draft.value = "";
}

async function save(item: AdminApiSettingItem): Promise<void> {
  await runSave(async () => {
    const { setting } = await adminApi.updateSetting(item.key, draft.value);
    applyItem(setting);
    notice.value = `${item.label} 已生效：${setting.display}`;
    cancelEdit();
  });
}

async function reset(item: AdminApiSettingItem): Promise<void> {
  await runSave(async () => {
    const { setting } = await adminApi.clearSetting(item.key);
    applyItem(setting);
    notice.value = resetNotice(item, setting.display);
    cancelEdit();
  });
}

/** 就地替换一项（避免整页重新拉取导致编辑状态丢失）。 */
function applyItem(updated: AdminApiSettingItem): void {
  if (!view.value) {
    return;
  }
  view.value = {
    ...view.value,
    settings: view.value.settings.map((item) =>
      item.key === updated.key ? updated : item,
    ),
  };
}

/** 「恢复默认」的提示：说清会回到哪里（`.env` 值还是代码内置值）。 */
function defaultHint(item: AdminApiSettingItem): string {
  return item.envBacked ? "恢复为 .env 中的值" : "恢复为内置默认值";
}

/** 恢复成功后的提示语（同上一行口径）。 */
function resetNotice(item: AdminApiSettingItem, display: string): string {
  return `${item.label} 已恢复${item.envBacked ? " .env 默认值" : "内置默认值"}：${display}`;
}

function envDisplay(item: AdminApiEnvItem): string {
  if (item.secret) {
    return item.configured ? "已配置（不回显）" : "未配置";
  }
  return item.configured ? (item.value ?? "") : "未配置";
}
</script>

<template>
  <section>
    <PageHead title="配置" sub="机器人的全局开关和参数，修改后立即生效。">
      <RefreshButton v-if="allowed" :busy="loading" @click="load" />
      <template v-if="allowed" #help>
        <p>
          与机器人中的 <code>/config</code> 使用同一份数据，每次修改均会记入审计。配置值保存在数据库中，
          <code>.env</code> 中的同名项仅在首次启动时导入，之后修改文件不再生效。
        </p>
      </template>
    </PageHead>

    <p v-if="!allowed" class="panel placeholder">需要全局超管（240）才能查看与修改配置。</p>
    <template v-else>
      <PageFeedback
        :error="error"
        :notice="notice"
        :loading="loading"
        :empty="view === null"
      />

      <template v-if="view">
        <p v-for="issue in view.issues" :key="issue" class="error">{{ issue }}</p>

        <div class="panel">
          <ul class="queue">
            <li
              v-for="item in view.settings"
              :id="item.key"
              :key="item.key"
              class="setting"
              :class="{ wanted: item.key === wanted }"
            >
              <div>
                <p class="strong">{{ item.label }}</p>
                <p class="muted-text"><code>{{ item.envKey }}</code></p>
              </div>
              <template v-if="editingKey === item.key">
                <div class="setting-value">
                  <select
                    v-if="typeof item.value === 'boolean'"
                    v-model="draft"
                    :aria-label="item.label"
                  >
                    <option value="true">开</option>
                    <option value="false">关</option>
                  </select>
                  <select
                    v-else-if="item.choices"
                    v-model="draft"
                    :aria-label="item.label"
                  >
                    <option
                      v-for="choice in choicesOf(item)"
                      :key="choice.value"
                      :value="choice.value"
                    >
                      {{ choice.label }}
                    </option>
                  </select>
                  <input
                    v-else
                    v-model="draft"
                    type="text"
                    :aria-label="item.label"
                    @keyup.enter="save(item)"
                  />
                  <span v-if="item.unit" class="hint">{{ item.unit }}</span>
                </div>
                <div class="actions">
                  <button type="button" :disabled="saving" @click="save(item)">保存</button>
                  <button type="button" class="link" @click="cancelEdit">取消</button>
                </div>
              </template>
              <template v-else>
                <div>
                  <p class="break-all">{{ item.display }}</p>
                  <p class="muted-text">{{ item.source === "override" ? "已修改" : "默认值" }}</p>
                </div>
                <div class="actions">
                  <button
                    v-if="item.source === 'override'"
                    type="button"
                    class="text"
                    :disabled="saving"
                    :title="defaultHint(item)"
                    @click="reset(item)"
                  >
                    恢复默认
                  </button>
                  <button type="button" class="link" @click="startEdit(item)">修改</button>
                </div>
              </template>
            </li>
          </ul>
        </div>

        <h2 class="section-title">仅可在服务器上修改的项</h2>
        <p class="section-sub">
          在 <code>.env</code>（线上是 <code>data/.env</code>）中修改，修改后需重启。密钥仅显示是否已配置。
        </p>
        <div class="table-wrap fold">
          <table class="table cards">
            <thead>
              <tr>
                <th>说明</th>
                <th>名称</th>
                <th>当前值</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in envItems" :key="item.key">
                <td data-label="说明">{{ item.label }}</td>
                <td data-label="名称"><code>{{ item.key }}</code></td>
                <td data-label="当前值" class="reason" :class="{ hint: !item.configured }">
                  {{ envDisplay(item) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.setting.wanted {
  background: var(--brand-soft);
}

.setting {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) 160px;
  align-items: center;
  gap: 8px 20px;
}

.setting-value {
  display: flex;
  align-items: center;
  gap: 8px;
}

.setting-value input {
  min-width: 0;
  width: 100%;
  max-width: 260px;
}

.setting .actions {
  justify-content: flex-end;
}

@media (max-width: 860px) {
  .setting {
    grid-template-columns: minmax(0, 1fr) max-content;
  }

  .setting > :first-child {
    grid-column: 1 / -1;
  }
}
</style>
