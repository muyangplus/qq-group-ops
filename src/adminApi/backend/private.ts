import type {
  PrivateFaq,
  PrivateFaqInput,
  PrivateFaqService,
} from "../../modules/faq/faqService.js";
import type {
  AdminApiFaqItem,
  AdminApiFaqResult,
  AdminApiPrivateReaders,
  AdminApiPrivateWriters,
} from "../contract/index.js";
import { notFound } from "../errors.js";
import {
  orBadRequest,
  requireService,
  type AdminApiBackendContext,
} from "./context.js";

/** 私信：常见问答。审计只记问题，不记回答全文。 */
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

  const missing = (): never => {
    throw notFound("这条问答不存在，可能刚被删掉。");
  };

  return {
    faqs: async () => requireFaq().list().map(itemOf),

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

/** 去掉没传的字段，免得用 `undefined` 盖掉原值。 */
function definedFields(
  fields: { [K in keyof PrivateFaqInput]?: PrivateFaqInput[K] | undefined },
): Partial<PrivateFaqInput> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  );
}
