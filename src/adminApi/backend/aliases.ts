import { getLogger } from "../../kernel/logger.js";
import {
  CLASS_ALIAS_KIND_LABELS,
  type ClassAliasKind,
  type ClassAliasService,
} from "../../modules/profile/classAliases.js";
import type {
  AdminApiAliasItem,
  AdminApiAliasesReaders,
  AdminApiAliasesWriters,
} from "../contract/index.js";
import { orBadRequest, requireService, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

export function createAliasesBackend(
  ctx: AdminApiBackendContext,
): AdminApiAliasesReaders & AdminApiAliasesWriters {
  const { deps, audit, requireGlobalSuperAdmin } = ctx;

  const requireClassAliases = (): ClassAliasService =>
    requireService(
      deps.classAliases,
      "别名服务未启用（内存模式 / 只读巡检）。",
    );

  /** 别名表视图（读端点与写端点返回体共用）。 */
  const aliasItems = (): AdminApiAliasItem[] =>
    (deps.classAliases?.list() ?? []).map((alias) => ({
      alias: alias.alias,
      target: alias.target,
      kind: alias.kind,
    }));

  return {
    aliases: async () => aliasItems(),

    setAlias: async (input) => {
      requireGlobalSuperAdmin(input.actorId, "维护别名表");
      const service = requireClassAliases();
      const saved = orBadRequest(() => service.set(input.alias, input.target));
      audit({
        actorId: input.actorId,
        action: "admin_api:alias_set",
        reason: `别名 ${saved.alias} → ${saved.target}（${saved.kind}）`,
      });
      log.info("admin api set alias", {
        alias: saved.alias,
        target: saved.target,
        actorId: input.actorId,
      });
      return {
        ok: true,
        message: `已保存别名「${saved.alias}」→「${saved.target}」（${aliasKindLabel(saved.kind)}）。`,
        aliases: aliasItems(),
      };
    },

    removeAlias: async (input) => {
      requireGlobalSuperAdmin(input.actorId, "维护别名表");
      const service = requireClassAliases();
      const removed = service.remove(input.alias);
      audit({
        actorId: input.actorId,
        action: "admin_api:alias_remove",
        ok: removed,
        reason: removed ? `删除别名 ${input.alias}` : `别名不存在：${input.alias}`,
      });
      return {
        ok: removed,
        message: removed
          ? `已删除别名「${input.alias}」。`
          : `别名表中不存在「${input.alias}」。`,
        aliases: aliasItems(),
      };
    },
  };
}

/** 别名类型的展示名（与机器人 `/alias` 卡片同一套文案）。 */
function aliasKindLabel(kind: string): string {
  return CLASS_ALIAS_KIND_LABELS[kind as ClassAliasKind] ?? kind;
}
