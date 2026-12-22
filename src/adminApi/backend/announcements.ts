import { getLogger } from "../../kernel/logger.js";
import {
  ANNOUNCEMENT_NEXT_TIMES,
  DEFAULT_ANNOUNCEMENT_HOURLY_LIMIT,
  type AnnouncementMutationResult,
  type ScheduledAnnouncement,
  type ScheduledAnnouncementService,
  imageMimeOf,
  minuteKeyOf,
  nextTimesOfCron,
  parseCronExpression,
} from "../../modules/announcements/scheduledAnnouncements.js";
import type {
  AdminApiAnnouncementItem,
  AdminApiAnnouncementResult,
  AdminApiAnnouncementsReaders,
  AdminApiAnnouncementsView,
  AdminApiAnnouncementsWriters,
} from "../contract/index.js";
import type { AdminApiEntities } from "../entityRef.js";
import { badRequest, notFound } from "../errors.js";
import { requireService, type AdminApiBackendContext } from "./context.js";

const log = getLogger("admin-api");

type AnnouncementSwitches = Pick<
  AdminApiAnnouncementsView,
  "enabled" | "hourlyLimit" | "mentionEveryoneEnabled"
>;

export function createAnnouncementsBackend(
  ctx: AdminApiBackendContext,
): AdminApiAnnouncementsReaders & AdminApiAnnouncementsWriters {
  const { deps, entities, requireGroupAdmin } = ctx;

  /**
   * 定时发言的领域服务（与群里 `/announce` 同一个）：没装配就 503。
   *
   * 只读巡检进程没有内存态任务 → 只装配 reader（直接读 `group_settings`），写不了。
   */
  const requireAnnouncements = (): ScheduledAnnouncementService =>
    requireService(
      deps.scheduledAnnouncements,
      "定时发言未装配（只读巡检进程没有内存态任务）：请用机器人进程内的管理监听口改。",
    );

  /** 总开关 / 每小时上限都是热配置；没装配 platform 时按「关 + 默认上限」如实回。 */
  const announceSettings = (): AnnouncementSwitches => ({
    enabled: deps.platform?.get("scheduledAnnounceEnabled") ?? false,
    hourlyLimit:
      deps.platform?.get("scheduledAnnounceHourlyLimit") ??
      DEFAULT_ANNOUNCEMENT_HOURLY_LIMIT,
    mentionEveryoneEnabled: deps.platform?.get("mentionEveryoneEnabled") ?? false,
  });

  const announcementsView = (groupId: string): AdminApiAnnouncementsView =>
    announcementsViewOf({
      tasks: requireAnnouncements().list(groupId),
      entities,
      ...announceSettings(),
    });

  /**
   * 取一条任务并判门槛：按**这条任务所属群**判本群 130（不接受客户端传 group，
   * 免得「用 A 群的权限改 B 群的任务」）。
   */
  const requireTask = (
    input: { id: string; actorId: string },
    action: string,
  ): { service: ScheduledAnnouncementService; task: ScheduledAnnouncement } => {
    const service = requireAnnouncements();
    const task = service.find(input.id);
    if (!task) {
      throw badRequest("定时发言不存在（可能刚被删掉）。");
    }
    requireGroupAdmin(input.actorId, task.groupId, action);
    return { service, task };
  };

  const imageResult = (
    result: AnnouncementMutationResult,
    message: string,
  ): AdminApiAnnouncementResult => {
    if (!result.ok) {
      throw badRequest(result.error);
    }
    const task = result.announcement;
    return {
      ok: true,
      message,
      announcement: announcementItemOf({ task, entities }),
      announcements: announcementsView(task.groupId),
    };
  };

  return {
    /**
     * 定时发言列表（本群群管 130；HTTP 层已判过门槛）。
     *
     * 每项都带**后五次执行时间**（与 `/announce show` 同一口径），
     * 响应里带上总开关与每小时上限，页面据此提示「总开关关着，配了也不会发」。
     */
    scheduledAnnouncements: async (groupId) => announcementsView(groupId),

    /**
     * 新建一条定时发言：与 `/announce add` 同一个领域服务、同一份校验。
     *
     * **默认停用**（服务层写死 `enabled: false`），要显式开启才会触发；
     * 审计由领域服务统一写（`announce_create`，actor = 操作人），与指令层同一条记录。
     */
    createAnnouncement: async (input) => {
      requireGroupAdmin(input.actorId, input.groupId, "配置定时发言");
      const created = requireAnnouncements().create({
        groupId: input.groupId,
        cron: input.cron,
        content: input.content,
        actorId: input.actorId,
      });
      if (!created.ok) {
        throw badRequest(created.error);
      }
      log.info("admin api created announcement", {
        groupId: input.groupId,
        actorId: input.actorId,
        cron: created.announcement.cron,
      });
      return {
        ok: true,
        message: "已新建定时发言（默认停用；确认内容与时间表后再启用）。",
        announcement: announcementItemOf({
          task: created.announcement,
          entities,
        }),
        announcements: announcementsView(input.groupId),
      };
    },

    /** 改一条：只动传了的部分。 */
    updateAnnouncement: async (input) => {
      const { service, task } = requireTask(input, "修改定时发言");
      const updated = service.update(
        input.id,
        {
          ...(input.cron !== undefined ? { cron: input.cron } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.content !== undefined ? { content: input.content } : {}),
        },
        input.actorId,
      );
      if (!updated.ok) {
        throw badRequest(updated.error);
      }
      log.info("admin api updated announcement", {
        groupId: task.groupId,
        actorId: input.actorId,
        enabled: updated.announcement.enabled,
      });
      return {
        ok: true,
        message: updateMessage(input.enabled, updated.announcement.enabled),
        announcement: announcementItemOf({ task: updated.announcement, entities }),
        announcements: announcementsView(task.groupId),
      };
    },

    setAnnouncementImage: async (input) => {
      const { service } = requireTask(input, "修改定时发言");
      return imageResult(
        await service.setImage(input.id, input.data, input.actorId),
        "图片已保存。",
      );
    },

    removeAnnouncementImage: async (input) => {
      const { service } = requireTask(input, "修改定时发言");
      return imageResult(
        service.update(input.id, { content: { image: null } }, input.actorId),
        "图片已去掉。",
      );
    },

    announcementImage: async (input) => {
      const { service } = requireTask(input, "查看定时发言的图片");
      const image = await service.readImage(input.id);
      if (!image) {
        throw notFound("图片不在了，请重新上传。");
      }
      return { contentType: imageMimeOf(image.file), data: image.data };
    },

    /** 删除一条（本群 130）：不可逆，界面要二次确认。 */
    removeAnnouncement: async (input) => {
      const { service, task } = requireTask(input, "删除定时发言");
      const removed = service.remove(input.id, input.actorId);
      if (!removed.ok) {
        throw badRequest(removed.error);
      }
      return {
        ok: true,
        message: `已删除定时发言（\`${removed.announcement.cron}\`）。`,
        announcements: announcementsView(task.groupId),
      };
    },

    /**
     * 立即发一条：**真实发送**（群里能看到），同样计入每小时上限。
     *
     * 用途：配完先在群里看一眼效果，别等到点了才发现文案 / 按钮不对。
     */
    sendAnnouncement: async (input) => {
      const { service, task } = requireTask(input, "试发定时发言");
      const result = await service.sendNow(input.id, input.actorId);
      if (!result.ok) {
        throw badRequest(result.detail);
      }
      return {
        ok: true,
        message:
          "已立即发一条（这是真实发送，同样计入每小时上限）。" +
          (task.content.mentionAll ? " 试发不会 @全体，到点才会。" : "") +
          (task.enabled ? "" : " 注意：这条任务还是停用状态。"),
        announcement: announcementItemOf({ task, entities }),
        announcements: announcementsView(task.groupId),
      };
    },
  };
}

function updateMessage(requested: boolean | undefined, enabled: boolean): string {
  if (requested === undefined) {
    return "已保存定时发言。";
  }
  return enabled
    ? "已启用：下一次到点就会发出。"
    : "已停用：不会触发（任务保留）。";
}

/**
 * 一条定时发言 → API 形状（`/api/scheduled-announcements` 与只读巡检共用同一份换算）。
 *
 * 展示口径与其他列表一致：配置者 / 修改者出「QQ号 → 短码 → 截断 id」，长 id 留给详情；
 * 每次换算都顺带算**后五次执行时间**（`nextTimesOfCron`，与 `/announce show` 同一个函数）。
 */
export function announcementItemOf(options: {
  task: ScheduledAnnouncement;
  entities: AdminApiEntities;
  now?: Date;
}): AdminApiAnnouncementItem {
  const { task, entities } = options;
  const now = options.now ?? new Date();
  const parsed = parseCronExpression(task.cron);
  return {
    id: task.id,
    groupId: task.groupId,
    group: entities.group(task.groupId),
    cron: task.cron,
    ...(parsed.ok ? {} : { cronError: parsed.error }),
    enabled: task.enabled,
    mode: task.content.mode,
    title: task.content.title,
    text: task.content.text,
    ...(task.content.quote !== undefined ? { quote: task.content.quote } : {}),
    buttons: task.content.buttons.map((button) => ({
      label: button.label,
      command: button.command,
      reply: button.reply === true,
    })),
    ...(task.content.image ? { image: task.content.image } : {}),
    mentionAll: task.content.mentionAll,
    reference: task.content.reference,
    nextTimes: nextTimesOfCron(task.cron, now, ANNOUNCEMENT_NEXT_TIMES).map(
      minuteKeyOf,
    ),
    ...(task.lastFiredAt !== undefined ? { lastFiredAt: task.lastFiredAt } : {}),
    createdBy: entities.user(task.createdBy),
    createdAt: task.createdAt,
    ...(task.updatedBy !== undefined
      ? { updatedBy: entities.user(task.updatedBy) }
      : {}),
    updatedAt: task.updatedAt,
  };
}

/** 定时发言列表视图：条目 + 总数 + 总开关 / 每小时上限（热配置，页面据此提示）。 */
export function announcementsViewOf(
  options: AnnouncementSwitches & {
    tasks: readonly ScheduledAnnouncement[];
    entities: AdminApiEntities;
    now?: Date;
  },
): AdminApiAnnouncementsView {
  const items = options.tasks.map((task) =>
    announcementItemOf({
      task,
      entities: options.entities,
      ...(options.now !== undefined ? { now: options.now } : {}),
    }),
  );
  return {
    items,
    total: items.length,
    enabled: options.enabled,
    hourlyLimit: options.hourlyLimit,
    mentionEveryoneEnabled: options.mentionEveryoneEnabled,
  };
}
