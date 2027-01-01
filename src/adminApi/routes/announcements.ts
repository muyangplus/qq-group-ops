import type { FastifyInstance } from "fastify";

import { PermissionLevel } from "../../kernel/enums.js";
import {
  ANNOUNCEMENT_IMAGE_MAX_BYTES,
  type AnnouncementContentInput,
} from "../../modules/announcements/scheduledAnnouncements.js";
import { badRequest } from "../errors.js";
import {
  bodyOf,
  paramsOf,
  queryOf,
  requireText,
  stringOf,
  type AdminApiBody,
} from "../http/request.js";
import { requireSource, type AdminApiRouteContext } from "../http/routeContext.js";

/** base64 比原图大三分之一，再留一点给 JSON 外壳。 */
const IMAGE_BODY_LIMIT = Math.ceil((ANNOUNCEMENT_IMAGE_MAX_BYTES * 4) / 3) + 1_024;

/** 定时发言（本群群管 130 自治）：与机器人 `/announce` 同一份数据、同一份校验。 */
export function registerAnnouncementRoutes(
  app: FastifyInstance,
  ctx: AdminApiRouteContext,
): void {
  /** 列表：每项带**后五次执行时间**，响应同时给总开关与每小时上限。 */
  app.get("/api/scheduled-announcements", async (request) => {
    const group = requireText(
      queryOf(request).group,
      "需要 ?group=<群 ID>：定时发言是按群配置的，没有跨群的「全部」。",
    );
    const scope = await ctx.readScope(request);
    scope.requireGroup(group, PermissionLevel.GroupAdmin);
    const announcements = requireSource(
      ctx.options.readers?.scheduledAnnouncements,
      "定时发言不可用（当前进程没有群配置仓储）：无法查看列表。",
    );
    return announcements(group);
  });

  /**
   * 新建：`{ group, cron, text, mode?, title?, quote?, buttons?, reference?, mentionAll? }`。
   *
   * **默认停用** —— 与 `/announce add` 一致，先确认「要发什么 / 什么时候发」再启用。
   */
  app.post("/api/scheduled-announcements", async (request) => {
    const writers = ctx.writers();
    const body = bodyOf(request);
    const groupId = requireText(body.group, "需要 group（群 ID）。");
    const content = parseAnnouncementContent(body);
    requireText(
      body.cron,
      "需要 cron（标准 5 段：分 时 日 月 周；例：0 9 * * *）。",
    );
    const result = await writers.createAnnouncement({
      groupId,
      cron: body.cron as string,
      content,
      actorId: ctx.actorOf(request),
    });
    return { ok: result.ok, result };
  });

  /** 修改：只传要改的字段（`cron` / `enabled` / 内容字段）。 */
  app.put("/api/scheduled-announcements/:id", async (request) => {
    const writers = ctx.writers();
    const { id } = paramsOf<"id">(request);
    const body = bodyOf(request);
    const content = contentPatchOf(body);
    const cron = stringOf(body.cron);
    if (cron !== undefined && cron.trim().length === 0) {
      throw badRequest("cron 不能为空（修改时请填写完整的 5 段）。");
    }
    const result = await writers.updateAnnouncement({
      id: id.trim(),
      cron,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      content,
      actorId: ctx.actorOf(request),
    });
    return { ok: result.ok, result };
  });

  /** 图片：`{ data: <base64> }`。只有这个端点放宽请求体上限。 */
  app.post(
    "/api/scheduled-announcements/:id/image",
    { bodyLimit: IMAGE_BODY_LIMIT },
    async (request) => {
      const writers = ctx.writers();
      const { id } = paramsOf<"id">(request);
      const data = requireText(
        bodyOf(request).data,
        "需要 data（图片内容，base64）。",
      );
      const result = await writers.setAnnouncementImage({
        id: id.trim(),
        data: Buffer.from(data, "base64"),
        actorId: ctx.actorOf(request),
      });
      return { ok: result.ok, result };
    },
  );

  app.delete("/api/scheduled-announcements/:id/image", async (request) => {
    const writers = ctx.writers();
    const { id } = paramsOf<"id">(request);
    const result = await writers.removeAnnouncementImage({
      id: id.trim(),
      actorId: ctx.actorOf(request),
    });
    return { ok: result.ok, result };
  });

  /** 原图预览（页面里的 `<img>` 直接用这个地址，凭登录会话访问）。 */
  app.get("/api/scheduled-announcements/:id/image", async (request, reply) => {
    const writers = ctx.writers();
    const { id } = paramsOf<"id">(request);
    const image = await writers.announcementImage({
      id: id.trim(),
      actorId: ctx.actorOf(request),
    });
    return reply
      .header("content-type", image.contentType)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(Buffer.from(image.data));
  });

  /** 删除：不可逆，界面要二次确认。 */
  app.delete("/api/scheduled-announcements/:id", async (request) => {
    const writers = ctx.writers();
    const { id } = paramsOf<"id">(request);
    const result = await writers.removeAnnouncement({
      id: id.trim(),
      actorId: ctx.actorOf(request),
    });
    return { ok: result.ok, result };
  });

  /** 立即发一条：**真实发送**（群里能看到），同样计入每小时上限。 */
  app.post("/api/scheduled-announcements/:id/send", async (request) => {
    const writers = ctx.writers();
    const { id } = paramsOf<"id">(request);
    const result = await writers.sendAnnouncement({
      id: id.trim(),
      actorId: ctx.actorOf(request),
    });
    return { ok: result.ok, result };
  });
}

/** 修改时的内容：放在 `content` 里或直接平铺都认；两者都没有表示不改内容。 */
function contentPatchOf(body: AdminApiBody): AnnouncementContentInput | undefined {
  if (body.content === undefined && body.text === undefined) {
    return undefined;
  }
  return parseAnnouncementContent(
    typeof body.content === "object" && body.content !== null
      ? (body.content as AdminApiBody)
      : body,
  );
}

/**
 * 定时发言请求体 → `AnnouncementContentInput`（**只做形状校验**）。
 *
 * 业务校验（cron 5 段 / 正文长度 / 按钮上限 / 「纯文本不能带按钮」这类形态约束）
 * 全在领域服务里，与指令层 `/announce` 同一份；这里只把类型不对的挡在门外，
 * 免得把 `NaN` / 对象之类的东西塞进去。
 */
function parseAnnouncementContent(
  body: AdminApiBody,
): AnnouncementContentInput {
  const content: AnnouncementContentInput = {};
  if (body.mode !== undefined) {
    if (body.mode !== "text" && body.mode !== "card") {
      throw badRequest("mode 只能是 text（纯文本）或 card（卡片）。");
    }
    content.mode = body.mode;
  }
  for (const field of ["title", "text", "quote"] as const) {
    const value = body[field];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== "string") {
      throw badRequest(`${field} 必须为字符串。`);
    }
    content[field] = value;
  }
  for (const field of ["reference", "mentionAll"] as const) {
    const value = body[field];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== "boolean") {
      throw badRequest(`${field} 必须为 true / false。`);
    }
    content[field] = value;
  }
  if (body.buttons !== undefined) {
    content.buttons = parseButtons(body.buttons);
  }
  return content;
}

function parseButtons(
  value: unknown,
): NonNullable<AnnouncementContentInput["buttons"]> {
  if (!Array.isArray(value)) {
    throw badRequest("buttons 必须为数组（[{ label, command, reply? }]）。");
  }
  return value.map((item: unknown) => {
    if (typeof item !== "object" || item === null) {
      throw badRequest("buttons 中每一项必须为 { label, command }。");
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.label !== "string" || typeof raw.command !== "string") {
      throw badRequest("buttons 中每一项必须包含字符串 label 与 command。");
    }
    if (raw.reply !== undefined && typeof raw.reply !== "boolean") {
      throw badRequest("buttons 的 reply 必须为 true / false。");
    }
    return {
      label: raw.label,
      command: raw.command,
      ...(raw.reply === true ? { reply: true } : {}),
    };
  });
}
