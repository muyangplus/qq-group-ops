import { HealthRegistry } from "../kernel/health.js";
import type { FirstMenuPushState } from "../modules/guide/firstMenuPush.js";
import type { Services } from "./services.js";

/** 模块健康：单个模块加载失败只降级它自己（层 1），它的功能域由闸门拦住（层 2）。 */
export function createHealthRegistry(
  services: Services,
  menuState: FirstMenuPushState,
): HealthRegistry {
  const {
    platform,
    auditLog,
    joinAudit,
    joinLists,
    memberChanges,
    ruleHistory,
    configStore,
    groupMessageMode,
    identityMap,
    publicProfiles,
    shortCodes,
    permissions,
    activity,
    userProfiles,
    classAliases,
    privateFaq,
    notifyTopics,
    announcementStore,
    everyoneMention,
    joinReminder,
    polls,
    forms,
    feedback,
    notifications,
    blacklist,
    punishments,
    appeals,
    activityNotifications,
  } = services;
  return new HealthRegistry([
    { key: "platform", load: () => platform.load() },
    {
      key: "identity",
      load: async () => {
        await identityMap.reload();
        await publicProfiles.load();
      },
    },
    { key: "audit", load: () => auditLog.load() },
    {
      key: "join",
      load: async () => {
        await joinAudit.load();
        await memberChanges.load();
        await joinLists.load();
      },
    },
    {
      key: "config",
      load: async () => {
        await configStore.load();
        await ruleHistory.load();
      },
    },
    {
      key: "notify",
      load: async () => {
        await notifyTopics.load();
        await everyoneMention.load();
        await joinReminder.load();
        await notifications.load();
      },
    },
    { key: "permissions", load: () => permissions.load() },
    { key: "groupmessage", load: () => groupMessageMode.load() },
    {
      key: "activity",
      load: async () => {
        await activity.load();
        await activityNotifications.load();
      },
    },
    {
      key: "sanction",
      load: async () => {
        await punishments.load();
        await appeals.load();
      },
    },
    { key: "blacklist", load: () => blacklist.load() },
    { key: "shortcode", load: () => shortCodes.load() },
    { key: "profile", load: () => userProfiles.load() },
    { key: "alias", load: () => classAliases.load() },
    { key: "announce", load: () => announcementStore.load() },
    { key: "faq", load: () => privateFaq.load() },
    { key: "poll", load: () => polls.load() },
    { key: "form", load: () => forms.load() },
    { key: "feedback", load: () => feedback.load() },
    { key: "menu", load: () => menuState.load() },
  ]);
}
