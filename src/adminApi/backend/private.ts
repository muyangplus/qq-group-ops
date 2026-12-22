import type { PrivateMenuItem } from "../../infra/qq/qqOfficial.js";
import {
  isRateLimitedError,
  isUnknownOutcomeError,
  QQOfficialAPIError,
} from "../../infra/qq/qqOfficialError.js";
import { getLogger } from "../../kernel/logger.js";
import type {
  PrivateFaq,
  PrivateFaqInput,
  PrivateFaqService,
} from "../../modules/faq/faqService.js";
import {
  PRIVATE_MENU,
  PrivateMenuConflictError,
  type PrivateMenuService,
  type PrivateMenuStatus,
} from "../../modules/guide/privateMenu.js";
import type {
  AdminApiFaqItem,
  AdminApiFaqResult,
  AdminApiPrivateMenu,
  AdminApiPrivateMenuItem,
  AdminApiPrivateMenuResult,
  AdminApiPrivateReaders,
  AdminApiPrivateWriters,
} from "../contract/index.js";
import { conflict, notFound, qqRejected } from "../errors.js";
import {
  orBadRequest,
  requireService,
  type AdminApiBackendContext,
} from "./context.js";

const log = getLogger("admin-api");

/** 私信：常见问答与菜单。审计只记问题，不记回答全文。 */
export function createPrivateBackend(
  ctx: AdminApiBackendContext,
): AdminApiPrivateReaders & AdminApiPrivateWriters {
  const { deps, entities, audit, requireGlobalSuperAdmin } = ctx;

  const requireFaq = (): PrivateFaqService =>
    requireService(deps.privateFaq, "私信问答未装配（只读巡检模式）。");

  const itemOf = (faq: PrivateFaq): AdminApiFaqItem => ({
    id: faq.id,
    question: faq.question,
    keywords: [...faq.keywords],
    answer: faq.answer,
    enabled: faq.enabled,
    updatedBy: entities.user(faq.updatedBy),
    updatedAt: faq.updatedAt,
  });

  const done = (message: string): AdminApiFaqResult => ({
    ok: true,
    message,
    faqs: requireFaq().list().map(itemOf),
  });

  const requireMenu = (): PrivateMenuService =>
    requireService(deps.privateMenu, "私信菜单未装配（只读巡检模式）。");

  const menuResult = (
    message: string,
    status: PrivateMenuStatus,
  ): AdminApiPrivateMenuResult => ({
    ok: true,
    message,
    menu: menuView(status),
  });

  const missing = (): never => {
    throw notFound("这条问答不存在，可能刚被删掉。");
  };

  return {
    faqs: async () => requireFaq().list().map(itemOf),

    privateMenu: async () =>
      menuView(await requireMenu().status().catch(rethrowMenuError)),

    enablePrivateMenu: async ({ replace, actorId }) => {
      requireGlobalSuperAdmin(actorId, "启用私信菜单");
      const status = await requireMenu().enable(replace).catch(rethrowMenuError);
      audit({
        actorId,
        action: "admin_api:private_menu_enable",
        reason: status.previous
          ? "启用私信菜单，原来的菜单已存起来"
          : "启用私信菜单",
      });
      return menuResult("已启用。成员重新打开和机器人的聊天就能看到。", status);
    },

    disablePrivateMenu: async ({ actorId }) => {
      requireGlobalSuperAdmin(actorId, "停用私信菜单");
      const status = await requireMenu().disable().catch(rethrowMenuError);
      const restored = status.current.length > 0;
      audit({
        actorId,
        action: "admin_api:private_menu_disable",
        reason: restored ? "停用私信菜单，恢复原来的菜单" : "停用私信菜单",
      });
      return menuResult(
        restored ? "已停用，恢复成原来的菜单。" : "已停用。",
        status,
      );
    },

    createFaq: async ({ actorId, ...input }) => {
      requireGlobalSuperAdmin(actorId, "维护私信问答");
      const service = requireFaq();
      const faq = orBadRequest(() => service.create(input, actorId));
      audit({
        actorId,
        action: "admin_api:faq_create",
        reason: `新增问答：${faq.question}`,
      });
      return done(`已新增「${faq.question}」。`);
    },

    updateFaq: async ({ id, actorId, ...fields }) => {
      requireGlobalSuperAdmin(actorId, "维护私信问答");
      const service = requireFaq();
      const patch = definedFields(fields);
      const faq =
        orBadRequest(() => service.update(id, patch, actorId)) ?? missing();
      const toggled =
        Object.keys(patch).length === 1 && patch.enabled !== undefined;
      const verb = !toggled ? "修改" : faq.enabled ? "启用" : "停用";
      audit({
        actorId,
        action: "admin_api:faq_update",
        reason: `${verb}问答：${faq.question}`,
      });
      return done(`已${toggled ? verb : "保存"}「${faq.question}」。`);
    },

    removeFaq: async ({ id, actorId }) => {
      requireGlobalSuperAdmin(actorId, "维护私信问答");
      const faq = requireFaq().remove(id) ?? missing();
      audit({
        actorId,
        action: "admin_api:faq_remove",
        reason: `删除问答：${faq.question}`,
      });
      return done(`已删除「${faq.question}」。`);
    },
  };
}

function menuView(status: PrivateMenuStatus): AdminApiPrivateMenu {
  return {
    state: status.state,
    current: status.current.map(menuItemOf),
    ours: PRIVATE_MENU.map(menuItemOf),
    restores: status.previous !== undefined,
  };
}

function menuItemOf(item: PrivateMenuItem): AdminApiPrivateMenuItem {
  const action = item.send_message ?? item.link;
  return {
    name: item.name,
    ...(action !== undefined ? { action } : {}),
    ...(item.sub_menu_items
      ? { items: item.sub_menu_items.map(menuItemOf) }
      : {}),
  };
}

/** 官方错误码：机器人没有这个接口的权限。 */
const NO_PERMISSION_CODE = 11253;

/** QQ 不接受时把原因带给界面。 */
function rethrowMenuError(error: unknown): never {
  if (error instanceof PrivateMenuConflictError) {
    throw conflict(error.message);
  }
  if (isRateLimitedError(error)) {
    throw qqRejected("QQ 限制每分钟最多改 5 次菜单，过一会儿再试。");
  }
  if (error instanceof QQOfficialAPIError) {
    log.warn("private menu rejected by qq", {
      errorCode: error.errorCode,
      error: error.message,
    });
    throw qqRejected(
      error.errorCode === NO_PERMISSION_CODE
        ? "QQ 没有给这个机器人开通私信菜单，菜单没有变化。"
        : `QQ 没有接受：${error.reason}`,
    );
  }
  if (isUnknownOutcomeError(error)) {
    throw qqRejected("没等到 QQ 的回应，不确定有没有生效，点「刷新」看现在的菜单。");
  }
  throw error;
}

/** 去掉没传的字段，免得用 `undefined` 盖掉原值。 */
function definedFields(
  fields: { [K in keyof PrivateFaqInput]?: PrivateFaqInput[K] | undefined },
): Partial<PrivateFaqInput> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  );
}
