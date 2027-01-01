import type { FastifyInstance } from "fastify";

import { PermissionLevel } from "../../kernel/enums.js";
import type { FormInput } from "../../modules/forms/form.js";
import { badRequest, notFound } from "../errors.js";
import {
  bodyOf,
  paramsOf,
  queryOf,
  requireText,
  sendCsv,
  stringOf,
  textOf,
  type AdminApiBody,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

const NOT_WIRED =
  "收集表不可用（只读巡检模式）：请使用机器人进程内的管理监听口查看。";

/** 信息收集表：看、改、导出都要本群群管理员 130。 */
export function registerFormRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  app.get("/api/forms", async (request) => {
    const forms = requireSource(ctx.options.readers?.forms, NOT_WIRED);
    const group = textOf(queryOf(request).group);
    (await ctx.readScope(request)).requireGroupUnlessPlatform(
      group,
      "查看全部群的收集表",
      PermissionLevel.GroupAdmin,
    );
    return forms(group);
  });

  /** 一张表收到的内容（含填写人）。 */
  app.get("/api/forms/:code", async (request) => {
    const read = requireSource(ctx.options.readers?.form, NOT_WIRED);
    const scope = await ctx.readScope(request);
    const detail = await read(paramsOf<"code">(request).code);
    if (!detail) {
      throw notFound("该收集表不存在，可能已删除。");
    }
    scope.requireGroup(detail.form.groupId, PermissionLevel.GroupAdmin);
    return detail;
  });

  /** 新建：`{ group, title, intro?, questions, endsAt }`；不会自动发到群里。 */
  app.post("/api/forms", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    return writers.createForm({
      ...formInputOf(body),
      groupId: requireText(body.group, "需要 group（群 ID）。"),
      actorId: ctx.actorOf(request),
    });
  });

  /** 修改：标题、说明、题目、截止时间整份提交。 */
  app.put("/api/forms/:code", async (request) => {
    const writers = ctx.writers();
    return writers.updateForm({
      ...formInputOf(bodyOf(request)),
      code: paramsOf<"code">(request).code,
      actorId: ctx.actorOf(request),
    });
  });

  app.delete("/api/forms/:code", async (request) => {
    const writers = ctx.writers();
    return writers.removeForm({
      code: paramsOf<"code">(request).code,
      actorId: ctx.actorOf(request),
    });
  });

  app.post("/api/forms/:code/send", async (request) => {
    const writers = ctx.writers();
    return writers.sendForm({
      code: paramsOf<"code">(request).code,
      actorId: ctx.actorOf(request),
    });
  });

  app.post("/api/forms/:code/close", async (request) => {
    const writers = ctx.writers();
    return writers.closeForm({
      code: paramsOf<"code">(request).code,
      actorId: ctx.actorOf(request),
    });
  });

  /** 默认脱敏（没有填写人，填空题只写「已填」），`?full=1` 才是完整内容。 */
  app.get("/api/forms/:code/export.csv", async (request, reply) => {
    const writers = ctx.writers();
    const file = await writers.exportFormCsv({
      code: paramsOf<"code">(request).code,
      full: textOf(queryOf(request).full) === "1",
      actorId: ctx.actorOf(request),
    });
    return sendCsv(reply, file);
  });
}

function formInputOf(body: AdminApiBody): FormInput {
  const endsAt = new Date(requireText(body.endsAt, "需要 endsAt（截止时间）。"));
  if (Number.isNaN(endsAt.getTime())) {
    throw badRequest("endsAt 必须为 ISO 时间，例如 2026-12-31T10:00:00Z。");
  }
  return {
    title: requireText(body.title, "需要 title（标题）。"),
    intro: stringOf(body.intro) ?? "",
    questions: requireText(body.questions, "需要 questions（题目）。"),
    endsAt,
  };
}
