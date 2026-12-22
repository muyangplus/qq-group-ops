/** 定时发言的任务模型与上限（类型、`group_settings` 键、默认值）。 */

/** 群配置 KV 里存任务数组的键（`group_settings` 表，老库免迁移）。 */
export const ANNOUNCEMENT_SETTING_KEY = "scheduledAnnouncements";
/** 群配置 KV 里存「最近触发记录」的键（每小时上限 + 排查用）。 */
export const ANNOUNCEMENT_FIRES_KEY = "scheduledAnnouncementFires";

export const MAX_ANNOUNCEMENTS_PER_GROUP = 10;
export const MAX_ANNOUNCEMENT_BUTTONS = 5;
export const ANNOUNCEMENT_TEXT_MAX = 300;
export const ANNOUNCEMENT_TITLE_MAX = 30;
export const ANNOUNCEMENT_QUOTE_MAX = 200;
/** 每群每小时最多触发几次（防手滑写 `* * * * *` 把群刷屏 / 打满主动消息额度）。 */
export const DEFAULT_ANNOUNCEMENT_HOURLY_LIMIT = 6;
/** 默认卡片标题（`mode=card` 且没写 title 时）。 */
export const DEFAULT_ANNOUNCEMENT_TITLE = "定时发言";

/**
 * 消息形态：
 * - `text`：走**纯文本通道**（官方 `<@!openid>` 提及只在这条通道里生效）；
 * - `card`：Markdown 卡片（引用块与按钮都只在这条通道里可用）。
 */
export type AnnouncementMode = "text" | "card";

export interface AnnouncementButton {
  /** 按钮文字（最长 10 字，卡片标准硬约束）。 */
  label: string;
  /** 点击后发送的指令（与手输同一条权限 / 审计路径）。 */
  command: string;
  /** 点击后的指令**带引用回复本消息**（官方 `action.reply`）。 */
  reply?: boolean | undefined;
}

/** 随发言一起发的图片；原图在本地目录，这里只记文件名。 */
export interface AnnouncementImage {
  file: string;
  bytes: number;
}

export interface AnnouncementContent {
  mode: AnnouncementMode;
  title: string;
  /** 正文（纯文本模式直接发它；卡片模式作为 Markdown 正文）。 */
  text: string;
  /** 引用块原文（Markdown `>` 段落；只在卡片模式使用）。 */
  quote?: string | undefined;
  /** 自定义按钮（卡片模式）。 */
  buttons: readonly AnnouncementButton[];
  /** 图片单独成一条消息，先于正文发出；两种形态都能带。 */
  image?: AnnouncementImage | undefined;
  /** 到点发送时 @全体成员（总开关开着、当天没用过才会真的 @）。 */
  mentionAll: boolean;
  /**
   * 发送时**引用回复本群上一条机器人消息**（尽力而为）。
   *
   * 官方的引用回复需要目标消息的 `msg_id`，且只有 5 分钟被动窗口；定时发言手里通常没有。
   * 因此这里的口径是：5 分钟内有机器人刚发出去的消息就带引用，没有就**照常普通发送**
   * （正文里的引用块已经把原文展示出来了，观感不丢）。真机取证项见 TODO §4。
   */
  reference: boolean;
}

export interface ScheduledAnnouncement {
  id: string;
  groupId: string;
  /** 原始 cron 文本（5 段）；展示与解析都用它。 */
  cron: string;
  /** 默认**关闭**：新建任务一律 `false`，要显式开启才会发。 */
  enabled: boolean;
  content: AnnouncementContent;
  /** 上次触发时刻（`minuteKeyOf`）；重启后据此不重发同一分钟。 */
  lastFiredAt?: string | undefined;
  createdBy: string;
  createdAt: string;
  updatedBy?: string | undefined;
  updatedAt: string;
}

export interface AnnouncementFireRecord {
  taskId: string;
  /** ISO 时间戳。 */
  at: string;
}

/** 可局部更新的内容字段（指令层 / 后台都只传要改的那几个）。 */
export interface AnnouncementContentInput {
  mode?: AnnouncementMode | undefined;
  title?: string | undefined;
  text?: string | undefined;
  quote?: string | undefined;
  buttons?: readonly AnnouncementButton[] | undefined;
  reference?: boolean | undefined;
  /** `null` = 去掉图片。 */
  image?: AnnouncementImage | null | undefined;
  mentionAll?: boolean | undefined;
}
