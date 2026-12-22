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
  <h2 class="section-title">登录令牌</h2>
  <p class="hint">
    <code>/admin login</code> 发出去的链接是<b>一次性</b>的（默认 10 分钟过期）。
    这里能看到<b>谁手上还有没用的链接</b>（按成员聚合，不显示任何哈希），发错人时立刻吊销 ——
    <b>已经登录的会话是签名 cookie，不受影响</b>。<code>.env</code> 里的机器令牌只报把数与 scope，
    要吊销得登服务器改 <code>ADMIN_API_TOKENS</code>。
  </p>
  <p v-if="notice" :class="notice.ok ? 'hint' : 'error'">
    {{ notice.text }}
  </p>
  <p v-if="tokens.items.length === 0" class="hint">
    现在没有人手上留着未用的登录链接（共 {{ tokens.total }} 张）。
  </p>
  <div v-else class="table-wrap">
    <table id="admin-tokens" class="table cards">
      <thead>
        <tr>
          <th>成员</th>
          <th>未用令牌</th>
          <th>最早签发</th>
          <th>最晚到期</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in tokens.items" :key="item.userId">
          <td data-label="成员"><EntityLabel :entity="item.user" :fallback="item.userId" /></td>
          <td data-label="未用令牌">{{ item.count }} 张</td>
          <td data-label="最早签发" class="nowrap">{{ formatDateTime(item.createdAt) }}</td>
          <td data-label="最晚到期" class="nowrap">{{ formatDateTime(item.expiresAt) }}</td>
          <td data-label="操作">
            <button
              type="button"
              class="link"
              :disabled="busy"
              @click="target = item"
            >
              吊销
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <h3 class="sub-title">配置里的机器令牌（<code>ADMIN_API_TOKENS</code>）</h3>
  <p v-if="tokens.machine.length === 0" class="hint">
    没有配置机器令牌（<code>ADMIN_API_TOKENS</code> 未设置）。
  </p>
  <div v-else class="table-wrap">
    <table id="admin-machine-tokens" class="table cards">
      <thead>
        <tr>
          <th>#</th>
          <th>scope</th>
          <th>到期</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(machine, index) in tokens.machine" :key="index">
          <td data-label="#">{{ index + 1 }}</td>
          <td data-label="scope"><code>{{ machine.scopes.join(" ") }}</code></td>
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
    title="确认吊销登录令牌？"
    confirm-text="确认吊销"
    :busy="busy"
    @confirm="confirmRevoke"
    @close="target = null"
  >
    <p>
      会让该成员手上<b>所有还没用过的登录链接立刻失效</b>（发错人的补救，不用等 10 分钟 TTL）；
      <b>已经登录的会话不受影响</b>。
    </p>
    <p v-if="target" class="hint">
      <EntityLabel
        :entity="target.user"
        :fallback="target.userId"
      />
      · {{ target.count }} 张
    </p>
  </ModalDialog>
</template>
