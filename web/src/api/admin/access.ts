import type { AdminApiEntityRef } from "@/api/admin/shared";
import { api } from "@/api/client";
import { query } from "@/api/query";

/** 平台级名册（平台超管 240）：权限授予、身份映射、别名表。 */

/** 权限成员（一条授权指向的人）。 */
export interface AdminApiPermissionMember {
  userId: string;
  user: AdminApiEntityRef;
  /** 到期自动撤销；永久时缺省。 */
  expiresAt?: string;
}

/** 一个角色在某个范围内的成员（全局超管没有群）。 */
export interface AdminApiPermissionRoleList {
  role: string;
  roleLabel: string;
  members: AdminApiPermissionMember[];
}

export interface AdminApiPermissionGroupSummary {
  groupId: string;
  group: AdminApiEntityRef;
}

/** 权限总览（`GET /api/permissions`，平台超管 240）。 */
export interface AdminApiPermissionGrantsView {
  groups: AdminApiPermissionGroupSummary[];
  /** 全局角色（当前只有 `super`）。 */
  global: AdminApiPermissionRoleList[];
  group?: { group: AdminApiEntityRef; roles: AdminApiPermissionRoleList[] };
}

/** 授予 / 撤销的回执（`POST /api/permissions`）。 */
export interface AdminApiPermissionChangeResult {
  action: "grant" | "revoke";
  role: string;
  roleLabel: string;
  group?: AdminApiEntityRef;
  target: AdminApiEntityRef;
  /** 是否真的改动了（重复授予 / 撤销本来就没有的授权 → false）。 */
  changed: boolean;
  /** 改完之后该角色的成员（界面直接替换）。 */
  members: AdminApiPermissionMember[];
  message: string;
}

/** 一条身份映射（`GET /api/identities`，只读）。 */
export interface AdminApiIdentityItem {
  /** 内部 ID（openid / group_openid）。 */
  officialId: string;
  /** 展示信息：QQ号 / 群号。 */
  entity: AdminApiEntityRef;
  externalId: string;
  /** 首次绑定 / 最近改绑；老库或纯内存实现没有时缺省。 */
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminApiIdentitiesView {
  users: AdminApiIdentityItem[];
  groups: AdminApiIdentityItem[];
}

/** 别名表条目。 */
export interface AdminApiAliasItem {
  alias: string;
  target: string;
  /** `class` 班级 / `college` 学院 / `major` 专业。 */
  kind: string;
}

export interface AdminApiAliasResult {
  ok: boolean;
  message: string;
  aliases: AdminApiAliasItem[];
}

export const accessApi = {
  /** 权限总览（平台超管 240）：全局超管 + 选定群的三个群内角色。 */
  permissions: (params: { group?: string | undefined } = {}): Promise<AdminApiPermissionGrantsView> =>
    api.get<AdminApiPermissionGrantsView>(`/api/permissions${query(params)}`),

  /** 授予 / 撤销角色（平台超管 240）：与指令层 `/perm` 同一个服务。 */
  setPermission: (input: {
    action: "grant" | "revoke";
    role: string;
    group?: string | undefined;
    userId: string;
    /** 授予几天；不带 = 永久，只用于群里的角色。 */
    days?: number | undefined;
  }): Promise<{ ok: boolean } & AdminApiPermissionChangeResult> =>
    api.post<{ ok: boolean } & AdminApiPermissionChangeResult>(
      "/api/permissions",
      input,
    ),

  /** 身份映射只读（平台超管 240）：群号 ↔ 群 ID、QQ号 ↔ openid。 */
  identities: (): Promise<AdminApiIdentitiesView> =>
    api.get<AdminApiIdentitiesView>("/api/identities"),

  /** 别名表（平台超管 240）。 */
  aliases: (): Promise<{ aliases: AdminApiAliasItem[] }> =>
    api.get<{ aliases: AdminApiAliasItem[] }>("/api/aliases"),

  setAlias: (
    alias: string,
    target: string,
  ): Promise<{ ok: boolean } & AdminApiAliasResult> =>
    api.put<{ ok: boolean } & AdminApiAliasResult>("/api/aliases", {
      alias,
      target,
    }),

  removeAlias: (alias: string): Promise<{ ok: boolean } & AdminApiAliasResult> =>
    api.del<{ ok: boolean } & AdminApiAliasResult>(
      `/api/aliases/${encodeURIComponent(alias)}`,
    ),
};
