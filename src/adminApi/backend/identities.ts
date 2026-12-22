import type { IdentityBinding } from "../../modules/identity/identityBindingRepository.js";
import type {
  AdminApiIdentitiesReaders,
  AdminApiIdentitiesView,
} from "../contract/index.js";
import type { AdminApiEntities } from "../entityRef.js";
import type { AdminApiBackendContext } from "./context.js";

export function createIdentitiesBackend(
  ctx: AdminApiBackendContext,
): AdminApiIdentitiesReaders {
  const { deps, entities } = ctx;

  /** 没接库（纯内存单测 / 假模式）时的兜底来源：内存映射，没有绑定时间。 */
  const memoryBindings = (): IdentityBinding[] => [
    ...(deps.identityMap?.listUsers() ?? []).map((row) => ({
      kind: "user" as const,
      officialId: row.officialId,
      externalId: row.qq,
    })),
    ...(deps.identityMap?.listGroups() ?? []).map((row) => ({
      kind: "group" as const,
      officialId: row.officialId,
      externalId: row.groupNumber,
    })),
  ];

  return {
    identities: async () =>
      identitiesViewOf(
        (await deps.identityBindings?.findAll()) ?? memoryBindings(),
        entities,
      ),
  };
}

/** 绑定行 → 身份映射总览（机器人进程与只读巡检共用）。 */
export function identitiesViewOf(
  rows: readonly IdentityBinding[],
  entities: AdminApiEntities,
): AdminApiIdentitiesView {
  const itemsOf = (kind: IdentityBinding["kind"]) =>
    rows
      .filter((row) => row.kind === kind)
      .map((row) => ({
        officialId: row.officialId,
        entity:
          kind === "user"
            ? entities.user(row.officialId)
            : entities.group(row.officialId),
        externalId: row.externalId,
        ...(row.createdAt !== undefined
          ? { createdAt: row.createdAt.toISOString() }
          : {}),
        ...(row.updatedAt !== undefined
          ? { updatedAt: row.updatedAt.toISOString() }
          : {}),
      }));
  return { users: itemsOf("user"), groups: itemsOf("group") };
}
