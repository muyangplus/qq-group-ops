/** 定时发言在 `group_settings` 里的 JSON 解码：形状不对的条目跳过，不让坏数据拖垮启动。 */

import { getLogger } from "../../kernel/logger.js";
import { isAnnouncementImageFile } from "./announcementImages.js";
import {
  DEFAULT_ANNOUNCEMENT_TITLE,
  type AnnouncementButton,
  type AnnouncementContent,
  type AnnouncementFireRecord,
  type AnnouncementImage,
  type ScheduledAnnouncement,
} from "./announcementModel.js";

const log = getLogger("scheduled-announcements");

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null;
}

/**
 * 解析 `group_settings` 里存的定时发言 JSON（坏 JSON 记日志并当成空）。
 *
 * 导出给管理后台的**只读巡检模式**用：那台进程没有内存态服务，直接读同一张表。
 */
export function parseStoredAnnouncements(
  groupId: string,
  value: string,
): ScheduledAnnouncement[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    log.warn("invalid scheduled announcements json, treating as empty", {
      groupId,
    });
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed
    .map((item) => parseAnnouncement(item, groupId))
    .filter((task) => task !== undefined);
}

/** 解析「最近触发记录」；坏数据一律当成没有记录。 */
export function parseStoredFires(value: string): AnnouncementFireRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (item): item is AnnouncementFireRecord =>
      isObject(item) &&
      typeof item.taskId === "string" &&
      typeof item.at === "string",
  );
}

function parseAnnouncement(
  raw: unknown,
  groupId: string,
): ScheduledAnnouncement | undefined {
  if (
    !isObject(raw) ||
    typeof raw.id !== "string" ||
    typeof raw.cron !== "string"
  ) {
    return undefined;
  }
  const content = parseContent(raw.content);
  if (!content) {
    return undefined;
  }
  const createdAt =
    typeof raw.createdAt === "string"
      ? raw.createdAt
      : new Date(0).toISOString();
  return {
    id: raw.id,
    groupId,
    cron: raw.cron,
    enabled: raw.enabled === true,
    content,
    ...(typeof raw.lastFiredAt === "string"
      ? { lastFiredAt: raw.lastFiredAt }
      : {}),
    createdBy: typeof raw.createdBy === "string" ? raw.createdBy : "",
    createdAt,
    ...(typeof raw.updatedBy === "string" ? { updatedBy: raw.updatedBy } : {}),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : createdAt,
  };
}

function parseContent(raw: unknown): AnnouncementContent | undefined {
  if (!isObject(raw) || typeof raw.text !== "string") {
    return undefined;
  }
  const image = parseImage(raw.image);
  return {
    mode: raw.mode === "card" ? "card" : "text",
    title:
      typeof raw.title === "string" && raw.title.trim().length > 0
        ? raw.title
        : DEFAULT_ANNOUNCEMENT_TITLE,
    text: raw.text,
    ...(typeof raw.quote === "string" && raw.quote.length > 0
      ? { quote: raw.quote }
      : {}),
    buttons: Array.isArray(raw.buttons)
      ? raw.buttons.map(parseButton).filter((button) => button !== undefined)
      : [],
    ...(image ? { image } : {}),
    mentionAll: raw.mentionAll === true,
    reference: raw.reference === true,
  };
}

function parseImage(raw: unknown): AnnouncementImage | undefined {
  return isObject(raw) &&
    isAnnouncementImageFile(raw.file) &&
    typeof raw.bytes === "number"
    ? { file: raw.file, bytes: raw.bytes }
    : undefined;
}

function parseButton(raw: unknown): AnnouncementButton | undefined {
  if (
    !isObject(raw) ||
    typeof raw.label !== "string" ||
    typeof raw.command !== "string"
  ) {
    return undefined;
  }
  return {
    label: raw.label,
    command: raw.command,
    ...(raw.reply === true ? { reply: true } : {}),
  };
}
