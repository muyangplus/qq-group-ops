import type {
  AnnouncementContentInput,
} from "../../modules/announcements/scheduledAnnouncements.js";
import type { AdminApiEntityRef } from "../entityRef.js";

/**
 * 一条定时发言（`GET /api/scheduled-announcements`；**本群群管 130** 看本群）。
 *
 * 与机器人 `/announce` 同一份数据（群配置 KV），因此页面看到的与群里看到的一致。
 */
export interface AdminApiAnnouncementItem {
  id: string;
  /** 内部群 ID（筛选用的就是它）；展示请用 `group`。 */
  groupId: string;
  group: AdminApiEntityRef;
  /** cron 原文（标准 5 段，本地时区）。 */
  cron: string;
  /** 解析不了时的原因（正常时缺省；列表里照实标出来）。 */
  cronError?: string | undefined;
  enabled: boolean;
  mode: "text" | "card";
  title: string;
  text: string;
  quote?: string | undefined;
  buttons: Array<{ label: string; command: string; reply: boolean }>;
  /** 随发言一起发的图片；`file` 每次更换都会变。 */
  image?: { file: string; bytes: number } | undefined;
  /** 到点时 @全体成员。 */
  mentionAll: boolean;
  /** 发送时是否尽力引用回复上一条机器人消息。 */
  reference: boolean;
  /** **后五次执行时间**（本地时区 `YYYY-MM-DD HH:mm`）—— 与 `/announce show` 同一口径。 */
  nextTimes: string[];
  /** 上次触发时刻（`YYYY-MM-DD HH:mm`）；没触发过时缺省。 */
  lastFiredAt?: string | undefined;
  createdBy: AdminApiEntityRef;
  createdAt: string;
  updatedBy?: AdminApiEntityRef | undefined;
  updatedAt: string;
}

/** 定时发言列表视图（同时带上总开关与每小时上限，页面据此提示）。 */
export interface AdminApiAnnouncementsView {
  items: AdminApiAnnouncementItem[];
  total: number;
  /** 总开关（热配置）：关着时任务照旧保留，但一条都不会触发。 */
  enabled: boolean;
  /** 每群每小时上限（热配置；`0` = 不限）。 */
  hourlyLimit: number;
  /** @全体成员的总开关（热配置）；关着时 `mentionAll` 不生效。 */
  mentionEveryoneEnabled: boolean;
}

/** 定时发言写回执（增 / 改 / 启停 / 删 / 试发都用它）。 */
export interface AdminApiAnnouncementResult {
  ok: boolean;
  message: string;
  /** 被操作的那一条（删除时缺省）。 */
  announcement?: AdminApiAnnouncementItem | undefined;
  /** 操作后的整列表（页面一次往返就能刷新）。 */
  announcements: AdminApiAnnouncementsView;
}

/** 定时发言：读端点的数据源。 */
export interface AdminApiAnnouncementsReaders {
  /**
   * 定时发言（`GET /api/scheduled-announcements?group=`，本群群管 130）。
   *
   * 只读巡检模式也装配（读的是同一张 `group_settings` 表）。
   */
  scheduledAnnouncements?:
    | ((groupId: string) => Promise<AdminApiAnnouncementsView>)
    | undefined;
}

/** 定时发言：写操作。 */
export interface AdminApiAnnouncementsWriters {
  /**
   * 新建一条定时发言（**默认停用**，与指令层 `/announce add` 同一服务）。
   *
   * 门槛：目标**本群群管 130**；校验（cron 5 段 / 正文 / 按钮上限 / 形态约束）全在领域服务里，
   * 因此与群里的 `/announce` 完全同一份口径，不合法就 400 且不落库。
   */
  createAnnouncement(input: {
    groupId: string;
    cron: string;
    content: AnnouncementContentInput;
    actorId: string;
  }): Promise<AdminApiAnnouncementResult>;
  /** 改一条（cron / 内容 / 启停都可以只改一部分；门槛按**这条任务所属群**判本群 130）。 */
  updateAnnouncement(input: {
    id: string;
    cron?: string | undefined;
    enabled?: boolean | undefined;
    content?: AnnouncementContentInput | undefined;
    actorId: string;
  }): Promise<AdminApiAnnouncementResult>;
  /** 加图片或换一张（本群 130）；格式与大小由领域服务校验。 */
  setAnnouncementImage(input: {
    id: string;
    data: Uint8Array;
    actorId: string;
  }): Promise<AdminApiAnnouncementResult>;
  /** 去掉图片（本群 130）。 */
  removeAnnouncementImage(input: {
    id: string;
    actorId: string;
  }): Promise<AdminApiAnnouncementResult>;
  /** 原图，供页面预览（本群 130）；没有图片或文件不在时 404。 */
  announcementImage(input: {
    id: string;
    actorId: string;
  }): Promise<{ contentType: string; data: Uint8Array }>;
  /** 删除一条（本群 130）。 */
  removeAnnouncement(input: {
    id: string;
    actorId: string;
  }): Promise<AdminApiAnnouncementResult>;
  /**
   * 立即发一条试试（本群 130）。
   *
   * 这是**真实发送**（群里能看到），同样计入每小时上限 —— 免得被用来刷频。
   */
  sendAnnouncement(input: {
    id: string;
    actorId: string;
  }): Promise<AdminApiAnnouncementResult>;
}
