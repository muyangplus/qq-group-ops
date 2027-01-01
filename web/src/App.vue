<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useTemplateRef, watch } from "vue";
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";

import AppIcon, { type IconName } from "@/components/AppIcon.vue";
import BrandMark from "@/components/BrandMark.vue";
import EntityLabel from "@/components/EntityLabel.vue";
import LookSettings from "@/components/LookSettings.vue";
import PopMenu from "@/components/PopMenu.vue";
import QuickJump, { type JumpTarget } from "@/components/QuickJump.vue";
import { useSlider } from "@/composables/useSlider";
import { applyTheme } from "@/lib/theme";
import { preloadPage } from "@/router";
import { useQueueStore } from "@/stores/queue";
import { GROUP_ADMIN_LEVEL, useSessionStore } from "@/stores/session";

/**
 * 应用外壳：左侧分组导航 + 正文；手机上导航收进「更多」，常用几页放在底部标签栏。
 *
 * 「没登录就跳登录页」在路由守卫里做（`router.ts`），这里只管渲染与登出。
 */
const session = useSessionStore();
const queue = useQueueStore();
const route = useRoute();
const router = useRouter();

interface NavEntry {
  /** 对应 `router.ts` 的路由名，也是图标名。 */
  name: IconName;
  label: string;
  /** 等人处理的数量，0 不显示。 */
  count?: number;
  /** 路由名与图标名不同时单独给。 */
  route?: string;
  /** 快速跳转里也认的别的叫法。 */
  words?: string;
}

const RULE_TABS = [
  { tab: "schedules", label: "时段规则", words: "夜间 白天" },
  { tab: "try", label: "规则测试", words: "试一试 测试 拦截" },
  { tab: "history", label: "规则改动记录", words: "撤销 还原 改回 修改人" },
];

/** 定时发言和报表要群管理员（130）：只当审核员的人进去什么都做不了，不给入口。 */
const managesGroup = computed(
  () =>
    session.isSuperAdmin ||
    (session.identity?.permissions?.groups ?? []).some(
      (group) => group.level >= GROUP_ADMIN_LEVEL,
    ),
);

const pageOf = (entry: NavEntry): string => entry.route ?? entry.name;

/** 所有登录者都看得到的入口：先是等人处理的，再按「管人、办事、查记录」分。 */
const groups = computed((): Array<{ title: string; items: NavEntry[] }> => [
  {
    title: "待处理",
    items: [
      { name: "home", route: "dashboard", label: "工作台" },
      {
        name: "join",
        route: "pending",
        label: "入群审批",
        count: queue.joins,
        words: "加群 申请 通过 拒绝 同步",
      },
      {
        name: "appeal",
        route: "appeals",
        label: "申诉",
        count: queue.appeals,
        words: "复核 撤销处罚",
      },
      { name: "feedback", label: "举报与意见", count: queue.feedback, words: "投诉 建议 反馈" },
    ],
  },
  {
    title: "成员",
    items: [
      { name: "people", label: "成员查询", words: "查人 搜索 成员 用户 记录" },
      {
        name: "punish",
        route: "punishments",
        label: "处罚",
        words: "禁言 解除 踢人 移出群 警告",
      },
      { name: "blacklist", label: "黑名单", words: "拉黑 封禁" },
    ],
  },
  {
    title: "群运营",
    items: [
      { name: "activity", route: "activities", label: "活动", words: "报名 名单 二维码" },
      ...(managesGroup.value
        ? ([
            { name: "forms", label: "收集表", words: "填表 问卷 信息收集" },
            {
              name: "announce",
              route: "announcements",
              label: "定时发言",
              words: "公告 提醒 定时消息",
            },
          ] as const)
        : []),
      {
        name: "rules",
        label: "群规则",
        words: "关键词 违禁词 刷屏 广告 欢迎语 入群审核 自动通过 入群名单",
      },
    ],
  },
  {
    title: "记录",
    items: [
      ...(managesGroup.value
        ? [{ name: "reports", label: "报表", words: "统计 数据 导出 进出" } as const]
        : []),
      { name: "audit", label: "审计", words: "日志 操作记录 修改人 导出" },
      { name: "deliveries", label: "投递记录", words: "未收到 通知 发送失败 推送" },
    ],
  },
]);

/** 平台级入口：非平台超管看不到（服务端也会 403）。 */
const PLATFORM_NAV: NavEntry[] = [
  { name: "status", label: "运行状态", words: "版本 重启 部署 回滚 登录链接 定时任务" },
  { name: "settings", label: "配置", words: "设置 总开关 时区 保留期" },
  { name: "notify", label: "通知", words: "订阅 门槛 推送 测试" },
  { name: "private", label: "私信", words: "常见问答 问答 菜单 faq" },
  { name: "permissions", label: "权限", words: "授权 管理员 审核员 超管 角色" },
  { name: "identities", label: "身份", words: "绑定 QQ号 群号 openid" },
  { name: "aliases", label: "别名", words: "班级 学院 专业" },
];

/** 手机底部标签栏：等人处理的几页。 */
const tabs = computed(() => groups.value[0]!.items);

/** 快速跳转能去的地方：菜单里的每一页，加上群规则里的几个标签。 */
const jumpTargets = computed((): JumpTarget[] => [
  ...[
    ...groups.value,
    ...(session.isSuperAdmin ? [{ title: "平台", items: PLATFORM_NAV }] : []),
  ].flatMap((group) =>
    group.items.map((entry) => ({
      icon: entry.name,
      label: entry.label,
      group: group.title,
      to: { name: pageOf(entry) },
      ...(entry.words ? { words: entry.words } : {}),
    })),
  ),
  ...RULE_TABS.map(({ tab, label, words }) => ({
    icon: "rules" as const,
    label,
    group: "群规则",
    to: { name: "rules", query: { tab } },
    words,
  })),
]);

/** 「个人记录」是从「查人」点进去的，侧栏上算同一处。 */
const isCurrent = (entry: NavEntry): boolean => entry.name === "people" && route.name === "person";

/** 侧栏选中项的底色跟着滑；菜单比屏幕长时，把当前页滚到看得见的地方。 */
const nav = useTemplateRef<HTMLElement>("nav");
useSlider(nav, ".router-link-exact-active", [() => route.fullPath, groups], (top, item) => {
  const box = nav.value;
  if (box && (top < box.scrollTop || top + item.offsetHeight > box.scrollTop + box.clientHeight - 44)) {
    box.scrollTop = top - box.clientHeight / 2;
  }
});

/** 正在换页：页面代码还没下载完时，顶上有一条细线在走。 */
const navigating = ref(false);
const stopWatching = [
  router.beforeEach((to, from) => {
    // 只换筛选条件时不算换页
    navigating.value = to.path !== from.path;
  }),
  router.afterEach(() => {
    navigating.value = false;
  }),
  router.onError(() => {
    navigating.value = false;
  }),
];
onUnmounted(() => stopWatching.forEach((stop) => stop()));

/** 第一屏忙完后，趁空闲把手机标签栏那几页先下载好；开了省流量就不下。 */
onMounted(() => {
  const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (!session.signedIn || saving) {
    return;
  }
  const fetchTabs = (): void => tabs.value.forEach((entry) => preloadPage({ name: pageOf(entry) }));
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(fetchTabs, { timeout: 5_000 });
  }
});

const menuOpen = ref(false);
/** 点的就是当前这一页时地址不变，菜单也要收起。 */
function onNavClick(event: MouseEvent): void {
  if ((event.target as HTMLElement).closest("a")) {
    menuOpen.value = false;
  }
}
watch(
  () => route.path,
  () => {
    menuOpen.value = false;
  },
);

/** 登录 / 换账号后重新数一遍待处理。 */
watch(
  () => session.identity?.userId,
  (userId) => {
    if (userId != null) {
      void queue.refresh();
    }
  },
  { immediate: true },
);

/** 会话剩余时间：让人知道什么时候会掉线。 */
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

/** 往下翻了之后，吸顶的标题行才需要底色；在最上面时和页面融为一体。 */
const scrolled = ref(false);
const onScroll = (): void => {
  scrolled.value = window.scrollY > 8;
};
onMounted(() => window.addEventListener("scroll", onScroll, { passive: true }));
onUnmounted(() => window.removeEventListener("scroll", onScroll));

/** 选了「跟随系统」时，系统切换明暗要立刻跟上。 */
let systemTheme: MediaQueryList | undefined;
const followSystem = (): void => applyTheme();
onMounted(() => {
  systemTheme = window.matchMedia?.("(prefers-color-scheme: dark)");
  systemTheme?.addEventListener?.("change", followSystem);
});
onUnmounted(() => systemTheme?.removeEventListener?.("change", followSystem));

async function signOut(): Promise<void> {
  await session.logout();
  await router.replace({ name: "login" });
}
</script>

<template>
  <div v-if="navigating" class="page-progress" role="progressbar" aria-label="正在打开页面" />
  <div class="app" :class="{ 'signed-in': session.signedIn }">
    <aside v-if="session.signedIn" id="sidebar" class="sidebar" :class="{ open: menuOpen }">
      <div class="brand">
        <RouterLink :to="{ name: 'dashboard' }">
          <span class="brand-mark"><BrandMark /></span>
          群管理后台
        </RouterLink>
        <button type="button" class="sidebar-close" aria-label="关闭菜单" @click="menuOpen = false">
          <AppIcon name="close" />
        </button>
      </div>
      <QuickJump :targets="jumpTargets" />
      <nav ref="nav" class="nav" aria-label="页面" @click="onNavClick">
        <div v-for="group in groups" :key="group.title" class="nav-group">
          <p>{{ group.title }}</p>
          <RouterLink
            v-for="entry in group.items"
            :key="entry.name"
            :to="{ name: pageOf(entry) }"
            :class="{ 'router-link-exact-active': isCurrent(entry) }"
            @pointerenter="preloadPage({ name: pageOf(entry) })"
          >
            <AppIcon :name="entry.name" />
            <span>{{ entry.label }}</span>
            <span v-if="entry.count" :key="entry.count" class="count">{{ entry.count }}</span>
          </RouterLink>
        </div>
        <div v-if="session.isSuperAdmin" class="nav-group">
          <p>平台</p>
          <RouterLink
            v-for="entry in PLATFORM_NAV"
            :key="entry.name"
            :to="{ name: entry.name }"
            @pointerenter="preloadPage({ name: entry.name })"
          >
            <AppIcon :name="entry.name" />
            <span>{{ entry.label }}</span>
          </RouterLink>
        </div>
      </nav>
      <div class="sidebar-foot">
        <!-- 登录账号也不露原始 openid：正文出 QQ号 / 短码，完整 id 收进「详情」 -->
        <div class="who">
          <EntityLabel
            :entity="session.identity?.user"
            :fallback="session.identity?.userId ?? '（未登录）'"
          />
          <em v-if="session.isSuperAdmin">全局超管</em>
        </div>
        <div class="flex gap-1">
          <PopMenu label="切换界面外观" icon="look" text="外观" plain><LookSettings /></PopMenu>
          <PopMenu label="账号" icon="account" text="账号">
            <p v-if="expiresIn" class="muted-text px-3 py-1.5">登录 {{ expiresIn }}</p>
            <button type="button" @click="signOut">登出</button>
          </PopMenu>
        </div>
      </div>
    </aside>

    <main class="page" :class="{ scrolled }">
      <RouterView />
    </main>

    <nav v-if="session.signedIn" class="tabbar" aria-label="常用页面">
      <RouterLink v-for="entry in tabs" :key="entry.name" :to="{ name: pageOf(entry) }">
        <AppIcon :name="entry.name" :size="22" />
        <span>{{ entry.label }}</span>
        <span v-if="entry.count" :key="entry.count" class="count">{{ entry.count > 99 ? "99+" : entry.count }}</span>
      </RouterLink>
      <button
        type="button"
        aria-controls="sidebar"
        :aria-expanded="menuOpen"
        @click="menuOpen = true"
      >
        <AppIcon name="menu" :size="22" />
        <span>更多</span>
      </button>
    </nav>
  </div>
</template>
