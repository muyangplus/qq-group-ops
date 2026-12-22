<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useSessionStore } from "@/stores/session";

/**
 * 登录页（E2-a 建链路，E2-b 补会话保持与回跳）。
 *
 * 三种进入方式：
 * - 机器人私信里的**登录链接**：`<PUBLIC_BASE_URL>/login?token=…` → 直接兑换；
 * - 链接在 QQ 里点不动时：手工把令牌粘进输入框；
 * - 会话过期 / 被撤销：路由守卫带 `?expired=1` 进来，页面说明「是过期，不是令牌错」。
 */
const session = useSessionStore();
const route = useRoute();
const router = useRouter();

const fromQuery = route.query["token"];
const token = ref(typeof fromQuery === "string" ? fromQuery : "");
const submitting = ref(false);

const expired = computed(() => route.query["expired"] === "1");
const redirect = computed(() => {
  const value = route.query["redirect"];
  return typeof value === "string" && value.startsWith("/") ? value : "/";
});

const canSubmit = computed(
  () => token.value.trim().length > 0 && !submitting.value,
);

async function submit(): Promise<void> {
  if (!canSubmit.value) {
    return;
  }
  submitting.value = true;
  try {
    await session.login(token.value.trim());
    // 回跳原地址（守卫来时记下的）；没有就回看板
    await router.replace(redirect.value);
  } catch {
    // 具体原因由 store 记在 error 里（令牌无效 / 已用过 / 过期都会说清），模板直接显示它
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="login">
    <div class="login-board">
      <p class="login-name">QQ 群管后台</p>
      <p>处理入群申请和申诉，管理处罚、活动与群规则。</p>
    </div>
    <div class="login-form">
      <h1>登录</h1>
      <p v-if="expired" class="error">
        登录已失效（到期、机器人重启或密钥更换），请重新登录。
      </p>
      <ol>
        <li>私信机器人发送 <code>/admin login</code>。</li>
        <li>点它回的链接就能登录；点不动时，把里面的令牌粘到下面。</li>
      </ol>

      <form @submit.prevent="submit">
        <label for="token">一次性令牌</label>
        <input
          id="token"
          v-model="token"
          type="password"
          autocomplete="off"
          spellcheck="false"
          placeholder="粘贴令牌"
        />
        <button type="submit" :disabled="!canSubmit">
          {{ submitting ? "登录中…" : "登录" }}
        </button>
      </form>

      <!-- 也包括「连不上后台」：那时会话读不出来，会被带到这一页 -->
      <p v-if="session.error && !submitting" class="error" role="alert">
        {{ session.error }}
      </p>
      <p class="muted-text">
        令牌只能用一次，默认 10 分钟内有效。登录后一直在用就不会掉线，闲置 12 小时需要重新登录。
      </p>
      <p class="muted-text">
        能登录服务器的人也可以执行 <code>pnpm admin:token --user=&lt;openid&gt;</code> 拿令牌。
      </p>
    </div>
  </section>
</template>

<style scoped>
.login {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  min-height: 100vh;
}

.login-board {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: 48px;
  background: var(--board);
  color: var(--chalk-dim);
}

.login-name {
  color: var(--chalk);
  font-size: 30px;
  font-weight: 600;
}

.login-form {
  display: grid;
  align-content: center;
  gap: 14px;
  width: 100%;
  max-width: 460px;
  margin: 0 auto;
  padding: 32px 24px;
}

.login-form h1 {
  margin: 0;
  font-size: 26px;
}

.login-form ol {
  display: grid;
  gap: 4px;
  margin: 0;
  padding-left: 20px;
}

.login-form form {
  display: grid;
  gap: 8px;
}

.login-form form button {
  margin-top: 6px;
}

.login-form p.error {
  margin: 0;
}

@media (max-width: 860px) {
  .login {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: max-content 1fr;
  }

  .login-board {
    padding: 28px 24px;
  }

  .login-name {
    font-size: 22px;
  }

  .login-form {
    align-content: start;
  }
}
</style>
