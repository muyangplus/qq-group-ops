import type { RichMessageSender } from "../../bot/richMessages.js";
import type { WriteQueue } from "../../infra/db/writeQueue.js";
import { getLogger } from "../../kernel/logger.js";
import type { GroupSettingsRepository } from "../rules/groupSettingsRepository.js";

const log = getLogger("everyone-mention");

/** 官方的 @全体 写法：机器人要是群管理员，每群每个自然日 1 次。真实群里还没验证过。 */
export const EVERYONE_TAG = "<qqbot-at-everyone />";

/** `group_settings` 里记「这个群哪天用过」的键，值是 `YYYY-MM-DD`。 */
export const EVERYONE_MENTION_KEY = "everyoneMentionDay";

/** 官方按北京时间算自然日，与服务器和展示时区无关。 */
const DAY_OFFSET_MS = 8 * 60 * 60 * 1_000;

/**
 * - `sent`：发出去了；
 * - `skipped`：没有发（总开关关着、今天用过、停机静默）；
 * - `failed`：平台明确拒绝，调用方可以去掉 @ 再发；
 * - `unknown`：没等到响应，可能已经发出，不要重发。
 */
export type EveryoneMentionResult =
  | { status: "sent"; messageId?: string | undefined }
  | { status: "skipped" | "failed" | "unknown"; reason: string };

export interface EveryoneMentionOptions {
  sender: Pick<RichMessageSender, "sendPlainToGroup" | "sendToGroup">;
  /** 全局总开关（热配置，默认关）。 */
  enabled: () => boolean;
  repository?: GroupSettingsRepository | undefined;
  queue?: WriteQueue | undefined;
  now?: (() => Date) | undefined;
}

/**
 * 群里 @全体成员 的唯一出口：总开关与「每群每天 1 次」都在这里判。
 *
 * 先记下「今天用过」再发，进程中途重启也不会当天发第二次；平台明确拒绝时才退回这一次。
 */
export class EveryoneMentionService {
  private readonly usedOn = new Map<string, string>();
  private readonly now: () => Date;

  public constructor(private readonly options: EveryoneMentionOptions) {
    this.now = options.now ?? (() => new Date());
  }

  public async load(): Promise<void> {
    const rows = (await this.options.repository?.findAll()) ?? [];
    this.usedOn.clear();
    for (const { groupId, key, value } of rows) {
      if (key === EVERYONE_MENTION_KEY) {
        this.usedOn.set(groupId, value);
      }
    }
  }

  public get enabled(): boolean {
    return this.options.enabled();
  }

  /** @全体 并带上一段文字。 */
  public async send(
    groupId: string,
    text: string,
  ): Promise<EveryoneMentionResult> {
    return this.enabled
      ? this.sendOnce(groupId, text, "text")
      : { status: "skipped", reason: "@全体 的总开关关着" };
  }

  /** `/testat all`：不看总开关（要先试通才会打开），但同样占用当天这一次。 */
  public probe(
    groupId: string,
    text: string,
    channel: "text" | "markdown",
  ): Promise<EveryoneMentionResult> {
    return this.sendOnce(groupId, text, channel);
  }

  private async sendOnce(
    groupId: string,
    text: string,
    channel: "text" | "markdown",
  ): Promise<EveryoneMentionResult> {
    const previous = this.usedOn.get(groupId);
    const today = new Date(this.now().getTime() + DAY_OFFSET_MS)
      .toISOString()
      .slice(0, 10);
    if (previous === today) {
      return { status: "skipped", reason: "本群今天已经 @ 过全体" };
    }
    this.record(groupId, today);
    const content = `${EVERYONE_TAG} ${text}`;
    const { sender } = this.options;
    const result =
      channel === "text"
        ? await sender.sendPlainToGroup(groupId, content)
        : await sender.sendToGroup(groupId, { markdown: content, text });
    if (result.outcomeUnknown) {
      log.warn("everyone mention outcome unknown", { groupId });
      return { status: "unknown", reason: result.detail };
    }
    // Markdown 被拒时发送器会退回不带标签的纯文本，那也不算 @ 到了
    if (!result.ok || (channel === "markdown" && result.mode === "text")) {
      const reason = result.detail || "平台拒收";
      this.record(groupId, previous);
      log.warn("everyone mention rejected", { groupId, error: reason });
      return { status: "failed", reason };
    }
    // `none`：停机静默拦下的，没有真的发
    if (result.mode === "none") {
      this.record(groupId, previous);
      return { status: "skipped", reason: result.detail };
    }
    log.info("everyone mention sent", { groupId });
    return { status: "sent", messageId: result.messageId };
  }

  private record(groupId: string, day: string | undefined): void {
    const { repository, queue } = this.options;
    if (day === undefined) {
      this.usedOn.delete(groupId);
    } else {
      this.usedOn.set(groupId, day);
    }
    if (repository) {
      queue?.enqueue("everyone.mention.save", () =>
        day === undefined
          ? repository.remove(groupId, EVERYONE_MENTION_KEY)
          : repository.save({ groupId, key: EVERYONE_MENTION_KEY, value: day }),
      );
    }
  }
}
