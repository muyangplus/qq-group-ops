<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import BrandMark from "@/components/BrandMark.vue";
import { useSessionStore } from "@/stores/session";

/**
 * 登录页（E2-a 建链路，E2-b 补会话保持与回跳）。
 *
 * 三种进入方式：
 * - 机器人私信里的**登录链接**：`<PUBLIC_BASE_URL>/login?token=…` → 直接兑换；
 * - 链接在 QQ 里点不动时：手工把令牌粘进输入框；
 * - 会话过期 / 权限没了：带 `?expired=` 进来，页面说明是哪一种，不是令牌错。
 */
const session = useSessionStore();
const route = useRoute();
const router = useRouter();

const fromQuery = route.query["token"];
const token = ref(typeof fromQuery === "string" ? fromQuery : "");
const submitting = ref(false);

/** 为什么被送回登录页；自己打开的登录页是空串。 */
const signedOutReason = computed(() => {
  switch (route.query["expired"]) {
    case "1":
      return "登录已失效（到期、机器人重启或密钥更换），请重新登录。";
    case "access":
      return "当前账号没有可管理的群，或全局超管已关闭群管理员登录。如需使用，请联系全局超管。";
    default:
      return "";
  }
});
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
    <div class="panel login-form">
      <span class="brand-mark"><BrandMark :size="34" /></span>
      <div>
        <h1 class="text-[26px] font-bold leading-tight tracking-tight">登录群管理后台</h1>
        <p class="hint mt-1">处理入群申请和申诉，管理处罚、活动与群规则。全局超管可查看所有群，群管理员和审核员仅可查看有权限的群。</p>
      </div>
      <p v-if="signedOutReason" class="error">{{ signedOutReason }}</p>
      <ol class="grid list-decimal gap-1 pl-5">
        <li>私信机器人发送 <code>/admin login</code>。</li>
        <li>点击回复中的链接即可登录；如链接无法打开，请将其中的令牌粘贴到下方。</li>
      </ol>

      <form class="grid gap-2" @submit.prevent="submit">
        <label for="token">一次性令牌</label>
        <input
          id="token"
          v-model="token"
          type="password"
          autocomplete="off"
          spellcheck="false"
          placeholder="粘贴令牌"
        />
        <button type="submit" class="mt-1.5" :disabled="!canSubmit">
          {{ submitting ? "登录中…" : "登录" }}
        </button>
      </form>

      <!-- 也包括「连不上后台」：那时会话读不出来，会被带到这一页 -->
      <p v-if="session.error && !submitting" class="error" role="alert">
        {{ session.error }}
      </p>
      <p class="muted-text">
        令牌仅可使用一次，默认 10 分钟内有效。登录后持续使用时会话保持有效，闲置 12 小时后需重新登录。
      </p>
      <p class="muted-text">
        具有服务器访问权限的人员也可执行 <code>pnpm admin:token --user=&lt;openid&gt;</code> 获取令牌。
      </p>
    </div>
  </section>
</template>

<style scoped>
.login {
  display: grid;
  place-items: center;
  min-height: 100vh;
  padding: 24px 16px;
}

.login-form {
  display: grid;
  gap: 16px;
  width: 100%;
  max-width: 460px;
  padding: 32px;
}

.login-form .brand-mark {
  width: 46px;
  height: 46px;
  border-radius: 14px;
}

.login-form p.error {
  margin: 0;
}

@media (max-width: 860px) {
  .login-form {
    padding: 24px 20px;
  }
}
</style>
