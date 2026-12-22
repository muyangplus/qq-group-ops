<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";

import EntityLabel from "@/components/EntityLabel.vue";
import { useSessionStore } from "@/stores/session";

/**
 * 应用外壳（E2-a）：顶部显示登录态与登出入口，正文交给路由。
 *
 * 「没登录就跳登录页」在路由守卫里做（`router.ts`），这里只管渲染与登出。
 */
const session = useSessionStore();

/**
 * 所有登录者都看得到的入口（`name` 对应 `router.ts` 的路由名）：
 * 够不够权限在页面里说明（列表类 120 起，定时发言 / 报表要 130）。
 */
const NAV = [
  { name: "dashboard", label: "概览" },
  { name: "pending", label: "待审批" },
  { name: "audit", label: "审计" },
  { name: "appeals", label: "申诉" },
  { name: "punishments", label: "处罚" },
  { name: "blacklist", label: "黑名单" },
  { name: "rules", label: "规则" },
  { name: "activities", label: "活动" },
  { name: "announcements", label: "定时发言" },
  { name: "reports", label: "报表" },
];

/** 平台级入口：非平台超管看不到（服务端也会 403）。 */
const PLATFORM_NAV = [
  { name: "status", label: "状态" },
  { name: "notify", label: "通知" },
  { name: "deliveries", label: "投递" },
  { name: "settings", label: "配置" },
  { name: "aliases", label: "别名" },
  { name: "permissions", label: "权限" },
  { name: "identities", label: "身份" },
];

const router = useRouter();
const route = useRoute();

const tabs = ref<HTMLElement | null>(null);

/** 窄屏上导航是横向滑动的：切页后把当前页滑进视野。 */
watch(
  () => route.name,
  async () => {
    await nextTick();
    tabs.value
      ?.querySelector(".router-link-active")
      ?.scrollIntoView?.({ block: "nearest", inline: "center" });
  },
  { immediate: true },
);

/** 会话剩余时间：E2-b 的「过期提示」，让人知道什么时候会掉线。 */
const expiresIn = computed((): string => {
  const at = session.identity?.expiresAt;
  if (!at) {
    return "";
  }
  const ms = new Date(at).getTime() - Date.now();
  if (ms <= 0) {
    return "会话已过期";
  }
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes >= 60 ? `${Math.round(minutes / 60)} 小时后过期` : `${minutes} 分钟后过期`;
});

async function signOut(): Promise<void> {
  await session.logout();
  await router.replace({ name: "login" });
}
</script>

<template>
  <header class="topbar">
    <RouterLink class="brand" :to="{ name: 'dashboard' }">
      qq-group-ops 管理后台
    </RouterLink>
    <nav v-if="session.signedIn" ref="tabs" class="tabs" aria-label="页面">
      <RouterLink v-for="entry in NAV" :key="entry.name" :to="{ name: entry.name }">
        {{ entry.label }}
      </RouterLink>
      <template v-if="session.isSuperAdmin">
        <span class="tabs-divider" />
        <RouterLink
          v-for="entry in PLATFORM_NAV"
          :key="entry.name"
          :to="{ name: entry.name }"
        >
          {{ entry.label }}
        </RouterLink>
      </template>
    </nav>
    <div class="topbar-right">
      <!-- 登录账号也不露原始 openid：正文出 QQ号 / 短码，完整 id 收进「详情」 -->
      <span v-if="session.signedIn" class="who">
        <EntityLabel
          :entity="session.identity?.user"
          :fallback="session.identity?.userId ?? '（未登录）'"
        />
        <em v-if="session.isSuperAdmin">平台超管</em>
      </span>
      <span v-if="expiresIn" class="muted-text">{{ expiresIn }}</span>
      <button
        v-if="session.signedIn"
        type="button"
        class="link"
        @click="signOut"
      >
        登出
      </button>
    </div>
  </header>
  <main class="page">
    <!-- 首次进来先问会话、再下载页面代码：这段时间别留一片空白 -->
    <p v-if="!session.loaded" class="placeholder">加载中…</p>
    <RouterView />
  </main>
</template>
