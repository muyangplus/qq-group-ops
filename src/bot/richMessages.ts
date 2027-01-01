import type { KeyboardPayload, QQOfficialAPI } from "../infra/qq/qqOfficial.js";
import { isUnknownOutcomeError } from "../infra/qq/qqOfficialError.js";
import { formatError } from "../kernel/errors.js";
import { getLogger } from "../kernel/logger.js";
import { type ManualCommandResolver, preferManualCommands } from "./manualCommands.js";

const log = getLogger("rich-messages");

/** 被出站守卫拦下时写进 `RichSendResult.detail` 的话（不是失败，是「按策略不发」）。 */
export const SILENCED_DETAIL = "停机静默：本条未发送";

/** 一条富消息：Markdown 正文 + 可选按钮 + 纯文本降级。 */
export interface RichMessage {
  markdown: string;
  keyboard?: KeyboardPayload | undefined;
  /** 客户端/平台都不支持富消息时发送的纯文本。 */
  text: string;
}

export type RichSendMode = "markdown+keyboard" | "markdown" | "text";

export interface RichSendResult {
  ok: boolean;
  /** 成功时为降级说明（空 = 完整富消息），失败时为错误信息。 */
  detail: string;
  mode: RichSendMode | "none";
  /**
   * 发送成功时官方返回的消息 id（`id`）。
   *
   * 目前只有「定时发言」这种**主动消息**会用它：被动窗口内拿它去引用回复。
   * 拿不到（平台没回、或降级路径没带）时缺省，调用方按「没有引用目标」处理。
   */
  messageId?: string | undefined;
  /** 没等到平台响应：消息可能已经发出去了，不要重发。 */
  outcomeUnknown?: boolean | undefined;
}

export interface RichReplyOptions {
  /** 被动回复的 `msg_id`；缺省时直接主动发送。 */
  msgId?: string | undefined;
  /** 被动回复全部失败后是否降级为主动发送（默认 true）。 */
  activeFallback?: boolean | undefined;
  /**
   * 没有按钮就没有意义的消息（如投票）：带按钮发不出去就算失败，不降级。
   *
   * 之前判定过「不支持按钮」也会再试一次，这样权限刚开通不用重启就能用。
   */
  requireKeyboard?: boolean | undefined;
}

/**
 * 出站守卫（ADR-0070 停机静默）：返回 `false` 就**不发这一条**。
 *
 * 只在 `runtime.ts` 装配时注入 —— 静默期间群聊一律不发、私信只发给平台超管。
 * 被拦下的发送返回 `{ ok: true, mode: "none", detail: "停机静默：本条未发送" }`：
 * 它是「按策略不发」而不是发送失败，别让调用方走降级 / 重试 / 报错那几条路。
 */
export type RichSendGuard = (
  target: "user" | "group",
  targetId: string,
) => boolean;

export interface RichMessageSenderOptions {
  sendGuard?: RichSendGuard | undefined;
}

interface Attempt {
  mode: RichSendMode;
  /**
   * 是否为被动回复（带 `msg_id`）。
   *
   * 群聊被动回复有 5 分钟窗口、单聊同一 `msg_id` 最多 5 次；主动发送则受
   * 「允许主动发送」开关与频控约束。两种通道都可能失败，所以统一做降级。
   */
  passive: boolean;
}

/**
 * 富消息发送器（Markdown + 内嵌按钮）。
 *
 * 三级降级：Markdown+按钮 → Markdown → 纯文本。
 * 自定义按钮是官方内邀能力，一旦被拒就记住该状态、后续不再尝试按钮，
 * 避免每条消息都白打一次。
 *
 * 回复指令时优先走**被动回复**（`msg_id`），全部失败再降级为主动发送；
 * 主动发送失败不影响事件处理链，由调用方决定是否记日志。
 */
export class RichMessageSender {
  /**
   * 自定义按钮可用性**按目标分开**记录：C2C 的一次失败不能连累群卡片（真机回归）。
   *
   * 之前的实现是一个全局布尔：沙箱下给新用户发私信 400「沙箱环境不能访问此资源」后，
   * 后续所有群卡片都被降级成 `keyboard:false`，群里彻底丢按钮。
   */
  private readonly keyboardDisabled = { user: false, group: false };

  public constructor(
    private readonly api: QQOfficialAPI,
    private readonly options: RichMessageSenderOptions = {},
  ) {}

  private manualCommands: ManualCommandResolver | undefined;

  /** 指令层比发送器晚装配，所以建好之后再接上；没接时按钮保持原样。 */
  public setManualCommands(resolve: ManualCommandResolver): void {
    this.manualCommands = resolve;
  }

  /**
   * 出站守卫：静默时直接「按策略不发」（见 `RichSendGuard`）。
   *
   * 返回 `undefined` = 可以发；否则返回那条「跳过」的结果。
   */
  private guardResult(
    target: "user" | "group",
    targetId: string,
  ): RichSendResult | undefined {
    const guard = this.options.sendGuard;
    if (!guard || guard(target, targetId)) {
      return undefined;
    }
    log.debug("outbound message skipped (silenced)", {
      target,
      targetId,
      cardTitle: "（静默中）",
    });
    return { ok: true, detail: SILENCED_DETAIL, mode: "none" };
  }

  /** 群里是否还能用自定义按钮（群卡片/群广播的主要判据）。 */
  public get keyboardAvailable(): boolean {
    return !this.keyboardDisabled.group;
  }

  /** 指定目标是否还能用自定义按钮（私信卡片判据）。 */
  public keyboardAvailableFor(target: "user" | "group"): boolean {
    return !this.keyboardDisabled[target];
  }

  /** 主动私聊发送。 */
  public sendToUser(
    userOpenid: string,
    message: RichMessage,
  ): Promise<RichSendResult> {
    const guarded = this.guardResult("user", userOpenid);
    return guarded ? Promise.resolve(guarded) : this.run("user", userOpenid, message, {});
  }

  /** 主动群聊发送。 */
  public sendToGroup(
    groupId: string,
    message: RichMessage,
    options: Pick<RichReplyOptions, "requireKeyboard"> = {},
  ): Promise<RichSendResult> {
    const guarded = this.guardResult("group", groupId);
    return guarded
      ? Promise.resolve(guarded)
      : this.run("group", groupId, message, options);
  }

  /**
   * 主动发一条**纯文本**群消息。
   *
   * 官方的内嵌格式（`<@!openid>` 提及、`@everyone`）**只在 `content` 里生效**，
   * 而 Markdown 消息（`msg_type=2`）的 payload 不带 `content`，所以「真 @ 到人」
   * 必须走这条纯文本通道；需要正文时再补发一张卡片。
   */
  public async sendPlainToGroup(
    groupId: string,
    content: string,
  ): Promise<RichSendResult> {
    const guarded = this.guardResult("group", groupId);
    if (guarded) {
      return guarded;
    }
    try {
      const response = await this.api.sendGroupMessage(groupId, content);
      return { ok: true, detail: "", mode: "text", ...messageIdField(response) };
    } catch (error) {
      return {
        ok: false,
        detail: describeError(error).text,
        mode: "none",
        ...(isUnknownOutcomeError(error) ? { outcomeUnknown: true } : {}),
      };
    }
  }

  /**
   * 主动发一张群图片（先上传，再发一条富媒体消息）。
   *
   * 静默检查放在上传之前：停机静默时连上传都不做。
   */
  public async sendImageToGroup(
    groupId: string,
    fileName: string,
    data: Uint8Array,
  ): Promise<{ ok: boolean; detail: string }> {
    const guarded = this.guardResult("group", groupId);
    if (guarded) {
      return guarded;
    }
    try {
      const { file_info: fileInfo } = await this.api.uploadGroupImage(
        groupId,
        fileName,
        data,
      );
      if (typeof fileInfo !== "string" || fileInfo.length === 0) {
        return { ok: false, detail: "上传响应缺少 file_info" };
      }
      await this.api.sendGroupImage(groupId, fileInfo);
      return { ok: true, detail: "" };
    } catch (error) {
      const { text } = describeError(error);
      return {
        ok: false,
        detail: isUnknownOutcomeError(error)
          ? `${text}（没等到响应，图片可能已经发出）`
          : text,
      };
    }
  }

  /** 主动发一条**纯文本**私聊消息（同样用于内嵌格式）。 */
  public async sendPlainToUser(
    userOpenid: string,
    content: string,
  ): Promise<RichSendResult> {
    const guarded = this.guardResult("user", userOpenid);
    if (guarded) {
      return guarded;
    }
    try {
      const response = await this.api.sendPrivateMessage(userOpenid, content);
      return { ok: true, detail: "", mode: "text", ...messageIdField(response) };
    } catch (error) {
      return {
        ok: false,
        detail: formatError(error),
        mode: "none",
      };
    }
  }

  /** 回复用户：优先被动回复，失败降级为主动发送。 */
  public replyToUser(
    userOpenid: string,
    message: RichMessage,
    options: RichReplyOptions = {},
  ): Promise<RichSendResult> {
    const guarded = this.guardResult("user", userOpenid);
    return guarded
      ? Promise.resolve(guarded)
      : this.run("user", userOpenid, message, options);
  }

  /** 回复群消息：优先被动回复，失败降级为主动发送。 */
  public replyToGroup(
    groupId: string,
    message: RichMessage,
    options: RichReplyOptions = {},
  ): Promise<RichSendResult> {
    const guarded = this.guardResult("group", groupId);
    return guarded
      ? Promise.resolve(guarded)
      : this.run("group", groupId, message, options);
  }

  private async run(
    target: "user" | "group",
    targetId: string,
    original: RichMessage,
    options: RichReplyOptions,
  ): Promise<RichSendResult> {
    const message = this.manualCommands
      ? preferManualCommands(
          original,
          target === "group" ? targetId : undefined,
          this.manualCommands,
        )
      : original;
    const msgId = options.msgId?.trim() ? options.msgId : undefined;
    const activeFallback = options.activeFallback ?? true;

    const modes: RichSendMode[] = [];
    const { requireKeyboard = false } = options;
    if (requireKeyboard || (message.keyboard && !this.keyboardDisabled[target])) {
      modes.push("markdown+keyboard");
    }
    if (!requireKeyboard) {
      modes.push("markdown", "text");
    }

    const attempts: Attempt[] = [];
    if (msgId) {
      for (const mode of modes) {
        attempts.push({ mode, passive: true });
      }
    }
    if (!msgId || activeFallback) {
      for (const mode of modes) {
        attempts.push({ mode, passive: false });
      }
    }

    const primary = attempts[0]!;
    let lastError = "";
    for (const attempt of attempts) {
      try {
        const response = await this.sendOnce(
          target,
          targetId,
          message,
          attempt.mode,
          attempt.passive ? msgId : undefined,
        );
        if (attempt.mode === "markdown+keyboard") {
          this.keyboardDisabled[target] = false;
        }
        return {
          ok: true,
          detail: describeAttempt(attempt, primary, Boolean(msgId)),
          mode: attempt.mode,
          ...messageIdField(response),
        };
      } catch (error) {
        const failure = describeError(error);
        lastError = failure.text;
        // **结果未知**（没等到响应：超时 / 连接被掐）→ 立刻停手：再换形态 / 换通道重发一次，
        // 用户就可能看到两条一样的消息（发送是非幂等的，见 ADR-0063）。
        // 顺带避免一个旧坑：以前的超时会被 `classifyKeyboardFailure` 判成「平台不支持按钮」，
        // 把这个目标的按钮**永久关掉** —— 那是把「这次没等到」当成了「以后都不行」。
        if (isUnknownOutcomeError(error)) {
          log.warn("rich message outcome unknown, not retrying", {
            target,
            mode: attempt.mode,
            passive: attempt.passive,
            error: lastError,
            cardTitle: cardTitleOf(message),
          });
          return {
            ok: false,
            detail: `${lastError}（结果未知：没等到响应，未重试以免重复发送）`,
            mode: "none",
            outcomeUnknown: true,
          };
        }
        // 只有「已知失败」（拿到响应 / 连都没连上）才继续降级与键盘判定
        if (attempt.mode === "markdown+keyboard" && !attempt.passive) {
          this.handleKeyboardFailure(target, failure, message);
        }
        log.debug("rich message attempt failed", {
          target,
          mode: attempt.mode,
          passive: attempt.passive,
          error: lastError,
          ...(failure.errorCode !== undefined
            ? { errorCode: failure.errorCode }
            : {}),
          ...(failure.traceId !== undefined ? { traceId: failure.traceId } : {}),
          cardTitle: cardTitleOf(message),
        });
      }
    }
    log.warn("rich message delivery failed", {
      target,
      error: lastError,
      passiveFirst: Boolean(msgId),
      cardTitle: cardTitleOf(message),
    });
    return { ok: false, detail: lastError, mode: "none" };
  }

  /**
   * 键盘被拒的分类处理。
   *
   * 只有**明确「平台不支持按钮」**时才永久关掉该目标的键盘；内容审核、沙箱、权限这类
   * 属于「这次不行」的错误（真机踩过：群规则卡片里列出违规词 → 400 消息内容违规），
   * 一旦当成「不支持」，这个群后续所有卡片都会永久丢按钮（与 C2C 那次同源的 bug）。
   */
  private handleKeyboardFailure(
    target: "user" | "group",
    failure: { text: string; errorCode?: number | undefined },
    message: RichMessage,
  ): void {
    if (this.keyboardDisabled[target]) {
      return;
    }
    const kind = classifyKeyboardFailure(failure.text);
    if (kind !== "unsupported") {
      log.warn("keyboard skipped for this message only", {
        target,
        kind,
        error: failure.text,
        ...(failure.errorCode !== undefined
          ? { errorCode: failure.errorCode }
          : {}),
        cardTitle: cardTitleOf(message),
        buttons: countButtons(message),
      });
      return;
    }
    this.keyboardDisabled[target] = true;
    log.warn(
      "custom keyboard rejected by platform, falling back to markdown/text",
      {
        target,
        error: failure.text,
        reason: kind,
        cardTitle: cardTitleOf(message),
        buttons: countButtons(message),
      },
    );
  }

  private sendOnce(
    target: "user" | "group",
    targetId: string,
    message: RichMessage,
    mode: RichSendMode,
    passiveMsgId: string | undefined,
  ): Promise<unknown> {
    const options =
      mode === "text"
        ? undefined
        : {
            markdown: message.markdown,
            ...(mode === "markdown+keyboard" && message.keyboard
              ? { keyboard: message.keyboard }
              : {}),
          };
    if (target === "user") {
      return mode === "text"
        ? this.api.sendPrivateMessage(targetId, message.text, passiveMsgId)
        : this.api.sendPrivateMessage(targetId, "", passiveMsgId, options);
    }
    return mode === "text"
      ? this.api.sendGroupMessage(targetId, message.text, passiveMsgId)
      : this.api.sendGroupMessage(targetId, "", passiveMsgId, options);
  }
}

/**
 * 键盘失败归类：
 *
 * - `sandbox`：沙箱环境限制（不是「不支持按钮」）；
 * - `permission`：应用无接口访问权限（没开接口，也不是「不支持按钮」）；
 * - `content`：内容审核/违规（跟这条消息的内容有关，换一张卡还能带按钮）；
 * - `unsupported`：其余按「平台确实用不了自定义按钮」处理（唯一会永久禁用键盘的情况）。
 */
export function classifyKeyboardFailure(
  error: string,
): "sandbox" | "permission" | "content" | "unsupported" {
  if (/沙箱环境/u.test(error)) {
    return "sandbox";
  }
  if (/应用无接口访问权限|无权限/u.test(error)) {
    return "permission";
  }
  if (/消息内容违规|内容违规|敏感|违规/u.test(error)) {
    return "content";
  }
  return "unsupported";
}

/** 从卡片 Markdown 里取标题（`## 标题`）——只记标题，不把正文写进日志。 */
export function cardTitleOf(message: RichMessage): string {
  const match = /^#+\s*(.+)$/mu.exec(message.markdown);
  return (match?.[1] ?? "").trim().slice(0, 40);
}

function countButtons(message: RichMessage): number {
  return (
    message.keyboard?.content.rows.reduce(
      (total, row) => total + row.buttons.length,
      0,
    ) ?? 0
  );
}

/**
 * 从官方响应里取消息 id（`id`；少数接口回 `message_id` 也认）。
 *
 * 取不到时返回空对象，方便用 `...messageIdField(response)` 直接摊进结果里。
 */
function messageIdField(
  response: unknown,
): { messageId?: string | undefined } {
  if (typeof response !== "object" || response === null) {
    return {};
  }
  const raw = response as Record<string, unknown>;
  const id = raw.id ?? raw.message_id;
  return typeof id === "string" && id.length > 0 ? { messageId: id } : {};
}

/** 官方错误里可用的定位信息：`errorCode` 与响应体里的 `trace_id`（日志用）。 */
export function describeError(error: unknown): {
  text: string;
  errorCode?: number | undefined;
  traceId?: string | undefined;
} {
  const text = formatError(error);
  const code = (error as { errorCode?: unknown } | null)?.errorCode;
  const payload = (error as { payload?: unknown } | null)?.payload;
  const trace =
    typeof payload === "object" && payload !== null
      ? ((payload as Record<string, unknown>).trace_id ??
        (payload as Record<string, unknown>).traceId)
      : undefined;
  return {
    text,
    ...(typeof code === "number" ? { errorCode: code } : {}),
    ...(typeof trace === "string" && trace.length > 0 ? { traceId: trace } : {}),
  };
}
/**
 * 降级说明：
 * - 第一个尝试成功 → 空字符串（完整富消息）；
 * - 按钮被跳过 → `markdown_fallback` / `text_fallback`；
 * - 被动回复失败改用主动发送 → `active_fallback`（可与其他标记组合）。
 */
function describeAttempt(
  attempt: Attempt,
  primary: Attempt,
  attemptedPassive: boolean,
): string {
  if (attempt.mode === primary.mode && attempt.passive === primary.passive) {
    return "";
  }
  const parts: string[] = [];
  if (attempt.mode !== "markdown+keyboard") {
    parts.push(`${attempt.mode}_fallback`);
  }
  if (attemptedPassive && !attempt.passive) {
    parts.push("active_fallback");
  }
  return parts.length > 0 ? parts.join("+") : "passive_fallback";
}
