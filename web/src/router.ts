import { createRouter, createWebHistory, type RouteLocationRaw } from "vue-router";

import { onUnauthorized } from "@/api/client";
import { useSessionStore } from "@/stores/session";
import LoginView from "@/views/LoginView.vue";

/**
 * 路由表与登录守卫（E2-a 建脚手架，E2-b 补会话保持，E2-c 逐页落地）。
 *
 * 页面按需加载：打开哪页才下载哪页的代码（登录页随入口一起下发，会话过期时能立刻显示）。
 *
 * 守卫只做**体验**：进来先问一次 `/auth/me`，没会话就带去登录页并记下原地址；
 * 能不能干活一律由服务端判（只读有逐路由门槛，写端点按本群 130 / 平台 240）。
 */
export const router = createRouter({
  history: createWebHistory(),
  // 换页从顶上看起，后退回到原来的位置；同一页只换参数（例如再查一次）不动
  scrollBehavior: (to, from, saved) => saved ?? (to.path === from.path ? false : { top: 0 }),
  routes: [
    { path: "/", name: "dashboard", meta: { title: "工作台" }, component: () => import("@/views/DashboardView.vue") },
    { path: "/pending", name: "pending", meta: { title: "入群审批" }, component: () => import("@/views/PendingView.vue") },
    { path: "/audit", name: "audit", meta: { title: "审计" }, component: () => import("@/views/AuditView.vue") },
    { path: "/punishments", name: "punishments", meta: { title: "处罚" }, component: () => import("@/views/PunishmentsView.vue") },
    { path: "/blacklist", name: "blacklist", meta: { title: "黑名单" }, component: () => import("@/views/BlacklistView.vue") },
    { path: "/appeals", name: "appeals", meta: { title: "申诉" }, component: () => import("@/views/AppealsView.vue") },
    // 查人：一个人的申请、处罚、申诉、黑名单、审计放在一页
    { path: "/people", name: "people", meta: { title: "成员查询" }, props: (to) => ({ q: String(to.query["q"] ?? "") }), component: () => import("@/views/PeopleView.vue") },
    { path: "/people/:userId", name: "person", meta: { title: "个人记录" }, props: true, component: () => import("@/views/PersonView.vue") },
    { path: "/deliveries", name: "deliveries", meta: { title: "投递记录" }, component: () => import("@/views/DeliveriesView.vue") },
    { path: "/notify", name: "notify", meta: { title: "通知" }, component: () => import("@/views/NotifyView.vue") },
    { path: "/rules", name: "rules", meta: { title: "群规则" }, component: () => import("@/views/RulesView.vue") },
    // 别名表是平台级数据（只给平台超管 240）：入口在超管那组导航里
    { path: "/aliases", name: "aliases", meta: { title: "别名" }, component: () => import("@/views/AliasesView.vue") },
    // 私信问答是平台级数据，入口在超管那组导航里
    { path: "/private", name: "private", meta: { title: "私信" }, component: () => import("@/views/PrivateView.vue") },
    { path: "/activities", name: "activities", meta: { title: "活动" }, component: () => import("@/views/ActivitiesView.vue") },
    { path: "/forms", name: "forms", meta: { title: "收集表" }, component: () => import("@/views/FormsView.vue") },
    { path: "/feedback", name: "feedback", meta: { title: "举报与意见" }, component: () => import("@/views/FeedbackView.vue") },
    // 定时发言（P0）：每群群管 130 各自配本群，入口对所有人可见（页面里选自己够 130 的群）
    { path: "/announcements", name: "announcements", meta: { title: "定时发言" }, component: () => import("@/views/AnnouncementsView.vue") },
    // 报表（E5）：平台超管看全量，其余人看本群（页面里选自己 ≥130 的群）
    { path: "/reports", name: "reports", meta: { title: "报表" }, component: () => import("@/views/ReportsView.vue") },
    // 权限（P3）：改的是判定权限的表，只有平台超管（240）能用
    { path: "/permissions", name: "permissions", meta: { title: "权限" }, component: () => import("@/views/PermissionsView.vue") },
    // 身份映射（P3）：只读展示，写（/bind user|groupid）刻意不搬
    { path: "/identities", name: "identities", meta: { title: "身份" }, component: () => import("@/views/IdentitiesView.vue") },
    { path: "/status", name: "status", meta: { title: "运行状态" }, component: () => import("@/views/StatusView.vue") },
    { path: "/settings", name: "settings", meta: { title: "配置" }, component: () => import("@/views/SettingsView.vue") },
    { path: "/login", name: "login", meta: { title: "登录" }, component: LoginView },
    { path: "/:pathMatch(.*)*", name: "not-found", redirect: "/" },
  ],
});

/**
 * 提前下载一页的代码：第一次打开时和「我是谁」同时去取，手指按下或鼠标移到导航上时先取好。
 * 重复调用不会重复下载；失败了不管，真正打开那页时会再试并走下面的 `onError`。
 */
export function preloadPage(to: RouteLocationRaw): void {
  for (const record of router.resolve(to).matched) {
    const page = record.components?.["default"];
    // 还没下载的是个返回 Promise 的函数；下载过的已经换成组件本身
    if (typeof page === "function" && !("setup" in page)) {
      void Promise.resolve((page as () => unknown)()).catch(() => undefined);
    }
  }
}

router.beforeEach(async (to) => {
  const session = useSessionStore();
  if (!session.loaded) {
    preloadPage(to);
    await session.load();
  }
  if (session.signedIn || to.name === "login") {
    return true;
  }
  // 没会话：带着原地址去登录页，登录成功后回跳（链接里的 ?token= 也一起带过去）
  return {
    name: "login",
    query: { ...to.query, redirect: to.fullPath },
  };
});

/**
 * 页面代码下载失败：多半是发了新版、旧页面引用的脚本文件已经不在了，带着目标地址整页刷新一次。
 * 10 秒内已经刷过就不再刷（文件真的缺了时不无限重载）；断网时也不刷，免得连当前页都丢掉。
 */
router.onError((_error, to) => {
  const key = "reloaded-at";
  const last = Number(sessionStorage.getItem(key) ?? 0);
  if (navigator.onLine && Date.now() - last > 10_000) {
    sessionStorage.setItem(key, String(Date.now()));
    window.location.assign(to.fullPath);
  }
});

/** 标签页标题跟着页面走：同时开着几页时分得清。 */
router.afterEach((to) => {
  const title = to.meta["title"];
  document.title =
    typeof title === "string" ? `${title} · QQ 群管理后台` : "QQ 群管理后台";
});

/**
 * 会话在页面停留期间失效（cookie 过期 / 机器人重启）时，任何一个 API 调用都会回 401：
 * 这里把用户送回登录页，并标记 `expired` 让登录页说清是过期还是权限没了。
 */
onUnauthorized((code) => {
  const current = router.currentRoute.value;
  if (current.name === "login") {
    return;
  }
  void router
    .replace({
      name: "login",
      query: { redirect: current.fullPath, expired: code === "access_revoked" ? "access" : "1" },
    })
    .then(() => {
      // 离开原页面后再清：菜单和账号名不该留在登录页旁边
      useSessionStore().identity = null;
    });
});
