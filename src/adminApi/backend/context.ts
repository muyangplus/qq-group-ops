import { randomUUID } from "node:crypto";

import {
  AuditStatus,
  PermissionLevel,
  PlatformLevel,
  type GroupLevel,
} from "../../kernel/enums.js";
import type { AdminApiRange, AdminApiSlice } from "../contract/index.js";
import { createAdminApiEntities, type AdminApiEntities } from "../entityRef.js";
import { badRequest, forbidden, unavailable } from "../errors.js";
import type { AdminApiBackendDeps } from "./types.js";
import { formatError } from "../../kernel/errors.js";

/** 一条管理面审计。 */
export interface AdminApiAuditEntry {
  /** 相关群；平台级动作不填（落库为空串）。 */
  groupId?: string | undefined;
  actorId: string;
  action: string;
  /** `false` = 被拒绝 / 没有真正生效；缺省为已执行。 */
  ok?: boolean | undefined;
  reason: string;
  /** 操作对象（审批的申请人等）：后台「审计」页的「操作对象」列。 */
  targetUserId?: string | undefined;
}

/**
 * 各业务域后端共用的上下文：服务图、展示层解析、审计与门槛。
 *
 * 权限判据与指令层保持一致；越权抛 403 并写一条 `admin_api:denied` 审计。
 */
export interface AdminApiBackendContext {
  readonly deps: AdminApiBackendDeps;
  /** 展示层解析器（群号 / QQ号 → 短码 → 截断 id）。 */
  readonly entities: AdminApiEntities;
  now(): Date;
  audit(entry: AdminApiAuditEntry): void;
  /** 本群审核员 120。 */
  requireGroupModerator(actorId: string, groupId: string, action: string): void;
  /** 本群群管理员 130。 */
  requireGroupAdmin(actorId: string, groupId: string, action: string): void;
  /** 平台超管 240。 */
  requireGlobalSuperAdmin(actorId: string, action: string): void;
  /** 人：openid / 已绑定的 QQ号 / #短码；认不出来就原样当 openid。 */
  resolveUser(raw: string): string;
}

export function createBackendContext(
  deps: AdminApiBackendDeps,
): AdminApiBackendContext {
  const now = deps.now ?? (() => new Date());

  const audit = (entry: AdminApiAuditEntry): void => {
    deps.auditLog.append({
      recordId: randomUUID(),
      groupId: entry.groupId ?? "",
      actorId: entry.actorId,
      action: entry.action,
      status: entry.ok === false ? AuditStatus.Rejected : AuditStatus.Executed,
      reason: entry.reason,
      ...(entry.targetUserId !== undefined
        ? { targetUserId: entry.targetUserId }
        : {}),
      createdAt: now(),
    });
  };

  const deny = (
    actorId: string,
    groupId: string,
    reason: string,
    message: string,
  ): never => {
    audit({ groupId, actorId, action: "admin_api:denied", ok: false, reason });
    throw forbidden(message);
  };

  const requireInGroup =
    (level: GroupLevel, role: string) =>
    (actorId: string, groupId: string, action: string): void => {
      if (!deps.permissions.meetsInGroup(actorId, groupId, level)) {
        deny(
          actorId,
          groupId,
          `${action} 需要本群${role}（${level}）`,
          `权限不足：需要该群的${role}或以上权限。`,
        );
      }
    };

  return {
    deps,
    // 没注入时退回「官方 id 自己当文本（过长则截断）」：只读巡检模式与单测可能没有绑定表 / 短码表
    entities: deps.entities ?? createAdminApiEntities(),
    now,
    audit,
    requireGroupModerator: requireInGroup(PermissionLevel.Moderator, "审核员"),
    requireGroupAdmin: requireInGroup(PermissionLevel.GroupAdmin, "群管理员"),
    requireGlobalSuperAdmin: (actorId, action) => {
      if (!deps.permissions.meetsGlobal(actorId, PlatformLevel.GlobalSuperAdmin)) {
        deny(
          actorId,
          "",
          `${action} 需要平台超级管理员（240）`,
          "权限不足：需要平台超级管理员。",
        );
      }
    },
    resolveUser: (raw) => {
      const value = raw.trim();
      if (value.length === 0) {
        throw badRequest("需要 userId（openid / 已绑定的 QQ号 / #短码）。");
      }
      const code = deps.shortCodes?.resolve(value);
      if (code?.kind === "user") {
        return code.targetId;
      }
      return deps.identityMap?.resolveUserId(value) ?? value;
    },
  };
}

/** 取列表的一段，**只换算这一段**：一页几十条，不该把几万条历史都换算一遍。 */
export function sliceOf<Row, Item>(
  rows: readonly Row[],
  { offset, limit }: AdminApiRange,
  itemOf: (row: Row) => Item,
): AdminApiSlice<Item> {
  return {
    total: rows.length,
    items: rows.slice(offset, offset + limit).map((row) => itemOf(row)),
  };
}

/** 本进程没装配这个服务时回 503，并说明原因。 */
export function requireService<T>(service: T | undefined, message: string): T {
  if (service === undefined) {
    throw unavailable(message);
  }
  return service;
}

/** 领域服务抛出的校验错误 → 400，中文原因原样给界面。 */
export function orBadRequest<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw badRequest(formatError(error));
  }
}

/** 审计理由里的自由文本压成单行并截断（审计表不该被一坨长值撑爆）。 */
export function truncate(value: string, max: number): string {
  const compact = value.split("\n").join(" ").trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
}
