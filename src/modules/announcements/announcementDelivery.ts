import { getLogger } from "../../kernel/logger.js";
import type { RichMessage, RichSendResult } from "../../bot/richMessages.js";
import { DEFAULT_PASSIVE_REPLY_WINDOW_MS } from "../../infra/qq/passiveReplyQuota.js";
import type { AnnouncementImageStore } from "./announcementImages.js";
import type { ScheduledAnnouncement } from "./announcementModel.js";
import { renderAnnouncementMessage } from "./announcementRender.js";

const log = getLogger("scheduled-announcements");

/** 发送通道（`RichMessageSender` 结构上就满足它，测试里可以给假实现）。 */
export interface AnnouncementSender {
  sendToGroup(groupId: string, message: RichMessage): Promise<RichSendResult>;
  replyToGroup(
    groupId: string,
    message: RichMessage,
    options: { msgId: string },
  ): Promise<RichSendResult>;
  sendPlainToGroup(groupId: string, content: string): Promise<RichSendResult>;
  sendImageToGroup(
    groupId: string,
    fileName: string,
    data: Uint8Array,
  ): Promise<{ ok: boolean; detail: string }>;
  sendToUser(userOpenid: string, message: RichMessage): Promise<RichSendResult>;
}

export interface AnnouncementDeliveryOptions {
  sender: AnnouncementSender | undefined;
  images: AnnouncementImageStore | undefined;
  now: () => Date;
  groupLabel: (groupId: string) => string;
}

export interface AnnouncementDeliveryResult extends RichSendResult {
  /** 图片没发出去的原因；正文照发，所以不算整条失败。 */
  imageError?: string | undefined;
}

/** 把一条定时发言送进群（含「引用回复」的尽力而为），以及失败时私信配置者。 */
export class AnnouncementDelivery {
  /** 每群最近一次发出的卡片（5 分钟被动窗口内才可用于「引用回复」）。 */
  private readonly lastMessages = new Map<string, { id: string; at: number }>();

  public constructor(private readonly options: AnnouncementDeliveryOptions) {}

  public async send(
    task: ScheduledAnnouncement,
  ): Promise<AnnouncementDeliveryResult> {
    const { sender } = this.options;
    if (!sender) {
      return { ok: false, detail: "发送通道未装配", mode: "none" };
    }
    const imageError = await this.sendImage(sender, task);
    const result = await this.sendText(sender, task);
    return imageError === undefined ? result : { ...result, imageError };
  }

  /** 每次都重新上传：官方返回的 `file_info` 有有效期，存下来到点可能已经失效。 */
  private async sendImage(
    sender: AnnouncementSender,
    { groupId, content }: ScheduledAnnouncement,
  ): Promise<string | undefined> {
    const { image } = content;
    if (!image) {
      return undefined;
    }
    const data = await this.options.images?.read(image);
    if (!data) {
      return "图片文件不在了，请重新上传";
    }
    const { ok, detail } = await sender.sendImageToGroup(
      groupId,
      image.file,
      data,
    );
    return ok ? undefined : detail;
  }

  private async sendText(
    sender: AnnouncementSender,
    { groupId, content }: ScheduledAnnouncement,
  ): Promise<RichSendResult> {
    if (content.mode === "text") {
      return sender.sendPlainToGroup(groupId, content.text);
    }
    const message = renderAnnouncementMessage(content);
    const msgId = content.reference ? this.recentMessageId(groupId) : undefined;
    const result =
      msgId !== undefined
        ? await sender.replyToGroup(groupId, message, { msgId })
        : await sender.sendToGroup(groupId, message);
    if (result.ok && result.messageId !== undefined) {
      this.lastMessages.set(groupId, {
        id: result.messageId,
        at: this.options.now().getTime(),
      });
    }
    return result;
  }

  /** 发送失败时只私信群管（最后改的人，没改过就是创建者），不在群里刷失败提示。 */
  public async notifyFailure(
    task: ScheduledAnnouncement,
    detail: string,
    title = "定时发言没有发出去",
  ): Promise<void> {
    const { sender, groupLabel } = this.options;
    const recipient = ownerOf(task);
    if (!sender || recipient.length === 0) {
      return;
    }
    try {
      await sender.sendToUser(recipient, {
        markdown: `## ${title}\n\n**群**：${groupLabel(task.groupId)}\n**时间表**：\`${task.cron}\`\n**原因**：${detail}`,
        text: `${title}：${detail}`,
      });
    } catch (error) {
      log.warn("failed to notify announcement owner", {
        taskId: task.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private recentMessageId(groupId: string): string | undefined {
    const entry = this.lastMessages.get(groupId);
    if (!entry) {
      return undefined;
    }
    const age = this.options.now().getTime() - entry.at;
    if (age >= DEFAULT_PASSIVE_REPLY_WINDOW_MS) {
      this.lastMessages.delete(groupId);
      return undefined;
    }
    return entry.id;
  }
}

/** 对这条任务负责的人：最后改的人，没改过就是创建者。 */
export function ownerOf(task: ScheduledAnnouncement): string {
  return task.updatedBy ?? task.createdBy;
}
