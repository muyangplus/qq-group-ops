import type { FastifyInstance } from "fastify";

import { badRequest } from "../errors.js";
import {
  bodyOf,
  paramsOf,
  requireText,
  stringItems,
  stringOf,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** 私信：常见问答、菜单（平台超管 240）。 */
export function registerPrivateRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  app.get("/api/private/faqs", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    const faqs = requireSource(
      ctx.options.readers?.faqs,
      "私信问答不可用（只读巡检模式）：请使用机器人进程内的管理监听口查看。",
    );
    return { faqs: await faqs() };
  });

  /** 新增：`{ question, answer, keywords?, enabled? }`，默认启用。 */
  app.post("/api/private/faqs", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    return writers.createFaq({
      question: requireText(body.question, "需要 question（问题）。"),
      answer: requireText(body.answer, "需要 answer（回答）。"),
      keywords: keywordsOf(body.keywords) ?? [],
      enabled: enabledOf(body.enabled) ?? true,
      actorId: ctx.actorOf(request),
    });
  });

  /** 修改：只传要改的字段。 */
  app.put("/api/private/faqs/:id", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    return writers.updateFaq({
      id: paramsOf<"id">(request).id,
      question: stringOf(body.question),
      answer: stringOf(body.answer),
      keywords: keywordsOf(body.keywords),
      enabled: enabledOf(body.enabled),
      actorId: ctx.actorOf(request),
    });
  });

  app.delete("/api/private/faqs/:id", async (request) => {
    const writers = ctx.writers();
    return writers.removeFaq({
      id: paramsOf<"id">(request).id,
      actorId: ctx.actorOf(request),
    });
  });

  /** 菜单现状：每次都实时问 QQ。 */
  app.get("/api/private/menu", async (request) => {
    (await ctx.readScope(request)).requirePlatform();
    const menu = requireSource(
      ctx.options.readers?.privateMenu,
      "私信菜单不可用（只读巡检模式）：请使用机器人进程内的管理监听口查看。",
    );
    return menu();
  });

  /** 启用：`{ replace? }`，`replace` = 确认覆盖别处配的菜单。 */
  app.post("/api/private/menu/enable", async (request) => {
    const writers = ctx.writers();
    return writers.enablePrivateMenu({
      replace: bodyOf(request).replace === true,
      actorId: ctx.actorOf(request),
    });
  });

  app.post("/api/private/menu/disable", async (request) => {
    const writers = ctx.writers();
    return writers.disablePrivateMenu({ actorId: ctx.actorOf(request) });
  });
}

function keywordsOf(value: unknown): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw badRequest("keywords 必须为字符串数组。");
  }
  return stringItems(value);
}

function enabledOf(value: unknown): boolean | undefined {
  if (value !== undefined && typeof value !== "boolean") {
    throw badRequest("enabled 必须为 true / false。");
  }
  return value;
}
