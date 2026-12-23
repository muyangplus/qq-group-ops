import type { AdminApiEntityRef } from "../entityRef.js";

/** 权限成员（一条授权指向的人；展示信息走 `AdminApiEntityRef`）。 */
export interface AdminApiPermissionMember {
  userId: string;
  user: AdminApiEntityRef;
  /** 到期自动撤销的时间；永久时不带。 */
  expiresAt?: string | undefined;
}

/** 一个角色在某个范围内的成员（全局超管没有群）。 */
export interface AdminApiPermissionRoleList {
  role: string;
  roleLabel: string;
  members: AdminApiPermissionMember[];
}

/** 有授权（或本次查询指定）的群，用于「权限」页的群选择器。 */
export interface AdminApiPermissionGroupSummary {
  groupId: string;
  group: AdminApiEntityRef;
}

/** 权限总览（`GET /api/permissions`，平台超管 240）。 */
export interface AdminApiPermissionGrantsView {
  /** 有任何群内授权的群；选了群时至少包含该群。 */
  groups: AdminApiPermissionGroupSummary[];
  /** 全局角色（当前只有 `super`）。 */
  global: AdminApiPermissionRoleList[];
  /** 选了群时的三个群内角色。 */
  group?: { group: AdminApiEntityRef; roles: AdminApiPermissionRoleList[] };
}

/** 授予 / 撤销的回执（`POST /api/permissions`，平台超管 240）。 */
export interface AdminApiPermissionChangeResult {
  action: "grant" | "revoke";
  role: string;
  roleLabel: string;
  group?: AdminApiEntityRef | undefined;
  target: AdminApiEntityRef;
  /** 是否真的改动了（重复授予 / 撤销本来就没有的授权 → `false`）。 */
  changed: boolean;
  /** 改完之后该角色在范围内的成员（界面直接替换）。 */
  members: AdminApiPermissionMember[];
  message: string;
}

/** 权限授予与撤销：读端点的数据源。 */
export interface AdminApiPermissionsReaders {
  /** 权限授权总览（`GET /api/permissions`，平台超管 240）。 */
  permissions?:
    | ((options: {
        group?: string | undefined;
      }) => Promise<AdminApiPermissionGrantsView>)
    | undefined;
}

/** 权限授予与撤销：写操作。 */
export interface AdminApiPermissionsWriters {
  /**
   * 授予 / 撤销角色（**平台超管 240**，与指令层 `/perm` 同一个 `PermissionService`）：
   * 这是「权限的权限」，所以门槛最高、界面必须二次确认并展示「改完谁失去了什么」。
   * 额外一条护栏：**不能撤销自己的全局超管**（改完就没权限改回来了，要让别人撤）。
   */
  setPermission(input: {
    action: "grant" | "revoke";
    role: string;
    group?: string | undefined;
    userId: string;
    actorId: string;
    /** 授予几天；不传 = 永久。只用于群内角色。 */
    days?: number | undefined;
  }): Promise<AdminApiPermissionChangeResult>;
}
