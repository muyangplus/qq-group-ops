<script setup lang="ts">
import { ref } from "vue";

import { adminApi, type AdminApiTokenItem, type AdminApiTokensView } from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import { errorText } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";

/** 登录令牌（只读 + 吊销，平台超管 240）：回答「我发的登录链接还能不能被用掉」。 */
const props = defineProps<{
  tokens: AdminApiTokensView;
  refresh: () => Promise<void>;
}>();

/** 待确认吊销的那一行（弹窗期间保持）。 */
const target = ref<AdminApiTokenItem | null>(null);
const busy = ref(false);
/** 上一次操作的回执（成功 / 失败都显示服务端给的原话）。 */
const notice = ref<{ ok: boolean; text: string } | null>(null);

/**
 * 确认吊销某成员手上全部**未用**的登录令牌。
 *
 * 只作用于还没兑换的登录链接：已经建立的会话是签名 cookie，不受影响（弹窗与回执都写明）。
 */
async function confirmRevoke(): Promise<void> {
  if (!target.value) {
    return;
  }
  busy.value = true;
  try {
    const { result } = await adminApi.revokeTokens(target.value.userId);
    notice.value = { ok: result.revoked > 0, text: result.message };
    await props.refresh();
  } catch (err) {
    notice.value = { ok: false, text: errorText(err) };
  } finally {
    busy.value = false;
    target.value = null;
  }
}
</script>

<template>
  <h2 class="section-title">未使用的登录链接</h2>
  <p class="section-sub">
    私信 <code>/admin login</code> 获取的链接仅可使用一次，默认 10 分钟后过期。如误发他人，可在此处吊销，<b>已登录的人不受影响</b>。
  </p>
  <p v-if="notice" :class="notice.ok ? 'ok' : 'error'" role="status">{{ notice.text }}</p>
  <p v-if="tokens.items.length === 0" class="panel placeholder">暂无未使用的登录链接。</p>
  <div v-else class="table-wrap fold">
    <table id="admin-tokens" class="table cards">
      <thead>
        <tr>
          <th>成员</th>
          <th>数量</th>
          <th>最早发出</th>
          <th>最晚到期</th>
          <th class="end">操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in tokens.items" :key="item.userId">
          <td data-label="成员">
            <EntityLabel avatar class="strong" :entity="item.user" :fallback="item.userId" />
          </td>
          <td data-label="数量">{{ item.count }} 张</td>
          <td data-label="最早发出" class="nowrap">{{ formatDateTime(item.createdAt) }}</td>
          <td data-label="最晚到期" class="nowrap">{{ formatDateTime(item.expiresAt) }}</td>
          <td class="ops">
            <div class="row-actions">
              <button type="button" class="link danger" :disabled="busy" @click="target = item">
                吊销
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <h2 class="section-title">机器令牌</h2>
  <p class="section-sub">
    配置在服务器的 <code>ADMIN_API_TOKENS</code> 中，如需吊销请在服务器上修改。此处仅显示权限范围和到期时间。
  </p>
  <p v-if="tokens.machine.length === 0" class="panel placeholder">未配置。</p>
  <div v-else class="table-wrap fold">
    <table id="admin-machine-tokens" class="table cards">
      <thead>
        <tr>
          <th>权限范围</th>
          <th>到期</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(machine, index) in tokens.machine" :key="index">
          <td data-label="权限范围"><code>{{ machine.scopes.join(" ") }}</code></td>
          <td data-label="到期" class="nowrap">
            {{ machine.expiresAt ? formatDateTime(machine.expiresAt) : "不过期" }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <!-- 吊销登录令牌：只作用在未兑换的链接上，改完不能撤销，所以先确认 -->
  <ModalDialog
    :open="target !== null"
    title="吊销登录链接？"
    confirm-text="确认吊销"
    danger
    :busy="busy"
    @confirm="confirmRevoke"
    @close="target = null"
  >
    <p v-if="target">
      <EntityLabel class="strong" :entity="target.user" :fallback="target.userId" :details="false" />
      持有的 {{ target.count }} 张未使用的登录链接将<b>立即失效</b>。
    </p>
    <p>已登录的会话不受影响。</p>
  </ModalDialog>
</template>
