import { JoinRequestStatus } from "../kernel/enums.js";
import type { ActivityDetailsRepository } from "../modules/activity/activityDetailsRepository.js";
import type { ActivityGroupRepository } from "../modules/activity/activityGroupRepository.js";
import type { ActivityWaitlistRepository } from "../modules/activity/activityWaitlistRepository.js";
import type { ActivityRepository } from "../modules/activity/activityRepository.js";
import {
  ANNOUNCEMENT_SETTING_KEY,
  parseStoredAnnouncements,
} from "../modules/announcements/scheduledAnnouncements.js";
import type { AuditRepository } from "../modules/audit/auditRepository.js";
import type { IdentityBindingRepository } from "../modules/identity/identityBindingRepository.js";
import type { JoinRequestRepository } from "../modules/join/joinRequestRepository.js";
import type { NotificationSubscriptionRepository } from "../modules/notifications/notificationRepository.js";
import type { PermissionRepository } from "../modules/permissions/permissionRepository.js";
import type { GroupConfigRepository } from "../modules/rules/groupConfigRepository.js";
import type { GroupSettingsRepository } from "../modules/rules/groupSettingsRepository.js";
import type { PlatformSettingsStore } from "../modules/settings/platformSettings.js";
import type { AdminTokenRepository } from "./adminTokenRepository.js";
import { activityItemOf } from "./backend/activities.js";
import { announcementsViewOf } from "./backend/announcements.js";
import { auditRecordOf } from "./backend/audit.js";
import { identitiesViewOf } from "./backend/identities.js";
import { pendingItemOf } from "./backend/join.js";
import { buildNotifyTopicViews } from "./backend/notify.js";
import { aggregateActiveAdminTokens } from "./backend/tokens.js";
import type {
  AdminApiActivityItem,
  AdminApiAuditReader,
  AdminApiReaders,
  AdminApiRulesView,
} from "./contract/index.js";
import type { AdminApiEntities } from "./entityRef.js";
import {
  describePermissions,
  loadAdminApiPermissions,
  type AdminApiPermissionsView,
} from "./permissions.js";

/** 只读巡检要读的表（`app/persistence.ts` 的 `Persistence` 满足它）。 */
export interface InspectionRepositories {
  activities: ActivityRepository;
  activityDetails: ActivityDetailsRepository;
  activityGroups: ActivityGroupRepository;
  activityWaitlist: ActivityWaitlistRepository;
  adminTokens: AdminTokenRepository;
  audit: AuditRepository;
  groupConfigs: GroupConfigRepository;
  groupSettings: GroupSettingsRepository;
  identityBindings: IdentityBindingRepository;
  joinRequests: JoinRequestRepository;
  notificationSubscriptions: NotificationSubscriptionRepository;
  permissions: PermissionRepository;
}

export interface Inspection {
  readers: AdminApiReaders;
  auditReader: AdminApiAuditReader;
  /** 权限画像（E2-d）与只读门槛（E1-g）共用同一份视图。 */
  permissionsOf(userId: string): Promise<AdminApiPermissionsView>;
}

/**
 * 只读巡检进程的数据源：没有机器人的内存态服务图，**直接读仓储**。
 *
 * 行 → API 形状的换算与 `backend/` 共用同一批函数，两种模式的返回体不会漂。
 * 没列出来的读端点依赖内存态，这里不装配 → 503。
 */
export function createInspection(
  repositories: InspectionRepositories,
  options: { entities: AdminApiEntities; platform: PlatformSettingsStore },
): Inspection {
  const { entities, platform } = options;
  return {
    auditReader: {
      // 保留期由 RetentionService 控制，量级有上限
      list: async () =>
        (await repositories.audit.findAll()).map((record) =>
          auditRecordOf(record, entities),
        ),
    },
    permissionsOf: (userId) => permissionsOf(repositories, userId, entities),
    readers: {
      pending: async () =>
        (await repositories.joinRequests.findAll())
          .filter((request) => request.status === JoinRequestStatus.Pending)
          .map((request) => pendingItemOf(request, entities)),
      rules: (groupId) => rulesOf(repositories, groupId, entities),
      notifyTopics: async () =>
        buildNotifyTopicViews(
          await repositories.notificationSubscriptions.findAll(),
        ),
      tokens: async () =>
        aggregateActiveAdminTokens(
          await repositories.adminTokens.listActive(),
          entities,
        ),
      identities: async () =>
        identitiesViewOf(await repositories.identityBindings.findAll(), entities),
      scheduledAnnouncements: async (groupId) => {
        const rows = await repositories.groupSettings.findAll();
        return announcementsViewOf({
          tasks: rows
            .filter(
              (row) =>
                row.groupId === groupId && row.key === ANNOUNCEMENT_SETTING_KEY,
            )
            .flatMap((row) => parseStoredAnnouncements(groupId, row.value)),
          entities,
          enabled: platform.get("scheduledAnnounceEnabled"),
          hourlyLimit: platform.get("scheduledAnnounceHourlyLimit"),
          mentionEveryoneEnabled: platform.get("mentionEveryoneEnabled"),
        });
      },
      activities: () => activitiesOf(repositories, entities),
    },
  };
}

/** 原始覆盖行；没有合并后的生效值（那要内存态的配置存储）。 */
async function rulesOf(
  repositories: InspectionRepositories,
  groupId: string,
  entities: AdminApiEntities,
): Promise<AdminApiRulesView> {
  const overrides = await repositories.groupConfigs.findAll();
  const settings = await repositories.groupSettings.findAll();
  return {
    groupId,
    group: entities.group(groupId),
    override:
      (overrides.find((row) => row.groupId === groupId) as unknown as
        | Record<string, unknown>
        | undefined) ?? null,
    settings: settings
      .filter((row) => row.groupId === groupId)
      .map((row) => ({ key: row.key, value: row.value })),
  };
}

async function activitiesOf(
  repositories: InspectionRepositories,
  entities: AdminApiEntities,
): Promise<AdminApiActivityItem[]> {
  const [activities, details, registrations, groupRows, waitlist] = await Promise.all([
    repositories.activities.findActivities(),
    repositories.activityDetails.findAll(),
    repositories.activities.findRegistrations(),
    repositories.activityGroups.findAll(),
    repositories.activityWaitlist.findAll(),
  ]);
  const codes = new Map(details.map((row) => [row.activityId, row.code]));
  const registered = countBy(registrations, (row) => row.activityId);
  const waitlisted = countBy(waitlist, (row) => row.activityId);
  const boundGroups = new Map<string, string[]>();
  for (const row of groupRows) {
    const groups = boundGroups.get(row.activityId) ?? [];
    groups.push(row.groupId);
    boundGroups.set(row.activityId, groups);
  }
  return activities.map((activity) =>
    activityItemOf(activity, {
      code: codes.get(activity.activityId) ?? "",
      registered: registered.get(activity.activityId) ?? 0,
      waitlisted: waitlisted.get(activity.activityId) ?? 0,
      // 没有任何绑定行时与 `ActivityService.listBoundGroups` 一致，回落到归属群
      boundGroupIds: (
        boundGroups.get(activity.activityId)?.sort() ?? [activity.groupId]
      ).filter((groupId) => groupId.length > 0),
      entities,
    }),
  );
}

/** 每次请求重新加载授权（表很小），与机器人共用两轴模型。 */
async function permissionsOf(
  repositories: InspectionRepositories,
  userId: string,
  entities: AdminApiEntities,
): Promise<AdminApiPermissionsView> {
  const permissions = await loadAdminApiPermissions(repositories.permissions);
  if (!permissions) {
    return { platformLevel: 0, groups: [] };
  }
  const [grants, configs, bindings] = await Promise.all([
    repositories.permissions.findAll(),
    repositories.groupConfigs.findAll(),
    repositories.identityBindings.findAll("group"),
  ]);
  // 群集合 = 授权行的群 ∪ 有规则覆盖的群 ∪ **绑过群号的群**（与机器人进程同一口径）：
  // 刚 `/bind group` 完、还没写过规则 / 授权行的群也要出现在后台群列表里。
  const groupIds = [
    ...grants.map((grant) => grant.groupId).filter((groupId) => groupId.length > 0),
    ...configs.map((row) => row.groupId),
    ...bindings.filter((row) => row.kind === "group").map((row) => row.officialId),
  ];
  return describePermissions(permissions, userId, groupIds, entities);
}

function countBy<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = keyOf(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
