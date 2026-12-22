import { getLogger } from "../../kernel/logger.js";
import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import { formatError, viewButton, type CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import { UserProfileError, type UserProfile } from "../profile/userProfiles.js";
import { ActivityRuleError, type Activity, type ActivityAnswer } from "./activity.js";
import { canManageActivity, type EnabledContext } from "./activityAccess.js";
import {
  announceActivityFull,
  notifyCreatorOfSignup,
  notifyPromoted,
} from "./activityBroadcasts.js";
import { code as codeOf } from "./activityCards.js";
import { checkAnswer, questionsVersion } from "./activitySignupForm.js";
import {
  collectAnswers,
  questionCard,
} from "./activityQuestionCards.js";
import { activityNotFoundCard, cardResult, renderResult } from "./activityReplies.js";

/**
 * 报名与取消报名（指令与按钮共用）。
 *
 * 消息落点（§B4 用户确认）：
 * - **群里操作**：群内一律静默，成功 / 候补 / 失败原因全部**私信**给本人；
 *   唯一例外是私信发不出去，这时群里回一条**不含任何结果**的提示，否则用户会以为没反应；
 * - **私聊操作**：原地回复。
 */

const log = getLogger("admin-commands");

export interface SignupRequest {
  /** 操作所在的群；私聊为 undefined。 */
  groupId: string | undefined;
  userId: string;
  code: string | undefined;
  /** 报名备注；活动有附加问题时是各题答案，用 `|` 分开（取消报名不用）。 */
  note?: string;
}

/** 报名操作的结果，以及它有没有走私信。 */
export interface SignupReply {
  card: CardResult;
  /**
   * - `none`：没走私信，`card` 要直接回在原处；
   * - `delivered`：已私信送达，原处不再发言；
   * - `attempted`：尝试过私信但不确认送达（活动不存在这类早期失败）。
   */
  dm: "none" | "delivered" | "attempted";
}

/** 指令路径：走过私信的结果标 `silent`，由发送层跳过群回复。 */
export function toCommandResult({ card, dm }: SignupReply): CardResult {
  return dm === "none" ? card : { ...card, silent: true };
}

/** 回调路径：已私信送达就返回 `undefined`（只回包、不发消息）。 */
export function toCallbackResult({ card, dm }: SignupReply): CardResult | undefined {
  return dm === "delivered" ? undefined : card;
}

/** 报名：校验资料与资格 → 正式报名或进候补 → 恰好满员时广播。 */
export async function joinActivity(
  ctx: EnabledContext,
  request: SignupRequest,
): Promise<SignupReply> {
  const { userId } = request;
  const activity = ctx.activity.findByCode(request.code ?? "");
  if (!activity) {
    return replyNotFound(ctx, request);
  }
  if (!ctx.userProfiles) {
    const reason = "个人资料服务未启用，无法校验报名资格。";
    return request.groupId === undefined
      ? replyHere(renderResult({ title: "报名未通过", lines: [reason] }, false))
      : dmEarlyFailure(ctx, userId, reason);
  }

  let profile: UserProfile;
  try {
    profile = ctx.userProfiles.requireComplete(userId);
    ctx.activity.checkEligibility(activity, profile);
  } catch (error) {
    if (error instanceof UserProfileError || error instanceof ActivityRuleError) {
      return replyJoinFailure(ctx, request, activity, error.message);
    }
    throw error;
  }

  const { activityId, capacity } = activity;
  const questions = activity.questions ?? [];
  let answers: ActivityAnswer[] = [];
  let outcome;
  try {
    if (questions.length > 0) {
      ctx.activity.assertCanJoin(activity, userId);
      const form = collectAnswers(ctx.activity, activity, userId, request.note ?? "");
      if (form.missing !== undefined) {
        return replyPrivately(
          ctx,
          request,
          questionCard(ctx.activity, activity, userId, form.missing),
        );
      }
      answers = form.answers;
    }
    outcome = ctx.activity.joinActivity({
      activityId,
      userId,
      displayName: profile.name,
      note: questions.length > 0 ? "" : (request.note ?? ""),
      answers,
    });
    ctx.activity.signupDrafts.delete(activityId, userId);
  } catch (error) {
    return replyJoinFailure(ctx, request, activity, formatError(error));
  }

  const total = ctx.activity.listRegistrations(activityId).length;
  const ticket = capacity === undefined ? `${total}` : `${total} / ${capacity}`;
  // 不阻塞报名人的回执（内部已兜住异常）
  void notifyCreatorOfSignup(ctx, activity, {
    userId,
    name: profile.name,
    result:
      outcome.status === "waitlisted"
        ? `进入候补 · 第 ${outcome.position} 位`
        : `报名成功 · 当前 ${ticket}`,
  });
  if (outcome.status === "waitlisted") {
    return replyPrivately(
      ctx,
      request,
      joinReceiptCard(activity, profile, ticket, {
        title: "候补登记",
        answers,
        body: `已进入候补 · 第 ${outcome.position} 位`,
      }),
    );
  }
  if (outcome.becameFull) {
    await announceActivityFull(ctx, activityId);
  }
  return replyPrivately(
    ctx,
    request,
    joinReceiptCard(activity, profile, ticket, {
      title: "报名成功",
      answers,
      body: `报名成功 · 当前 ${ticket}`,
    }),
  );
}

/**
 * 回答一道附加问题：记下答案，然后接着问下一题，答完就报名。
 *
 * `version` 是按钮带的题目指纹；题目改过就不收旧按钮的答案，直接按新题目重新问。
 */
export async function answerQuestion(
  ctx: EnabledContext,
  request: SignupRequest,
  input: { index: number; answer: string; version?: string | undefined },
): Promise<SignupReply> {
  const activity = ctx.activity.findByCode(request.code ?? "");
  const questions = activity?.questions ?? [];
  const question = questions[input.index];
  const stale =
    input.version !== undefined && input.version !== questionsVersion(questions);
  if (activity && !stale) {
    if (!question) {
      return replyJoinFailure(
        ctx,
        request,
        activity,
        questions.length === 0
          ? "这个活动没有附加问题，直接报名即可。"
          : `题号要填 1–${questions.length}。`,
      );
    }
    try {
      ctx.activity.signupDrafts.set(
        activity.activityId,
        request.userId,
        question.label,
        checkAnswer(question, input.answer),
      );
    } catch (error) {
      return replyPrivately(
        ctx,
        request,
        questionCard(
          ctx.activity,
          activity,
          request.userId,
          input.index,
          formatError(error),
        ),
        false,
      );
    }
  }
  return joinActivity(ctx, { ...request, note: "" });
}

/** 取消报名；空位自动递补还是冻结由活动配置决定，递补成功会私信被递补者。 */
export async function quitActivity(
  ctx: EnabledContext,
  request: SignupRequest,
): Promise<SignupReply> {
  const { userId } = request;
  const activity = ctx.activity.findByCode(request.code ?? "");
  if (!activity) {
    return replyNotFound(ctx, request);
  }
  const { activityId } = activity;
  const registration = ctx.activity.findRegistration(activityId, userId);
  if (!registration) {
    return replyPrivately(
      ctx,
      request,
      renderCard({ title: "取消报名", lines: ["**结果**：你还没有报名这个活动。"] }),
    );
  }

  const outcome = ctx.activity.cancelRegistrationWithPromotion(
    registration.registrationId,
    userId,
  );
  const fresh = ctx.activity.getActivity(activityId);
  const lines = ["**结果**：已取消报名。"];
  if (outcome.promoted) {
    await notifyPromoted(ctx, fresh, outcome.promoted);
    lines.push("**结果**：已自动递补候补第一位（已私信通知本人）。");
  } else if (outcome.heldSlots > 0) {
    lines.push(
      `**结果**：名额已冻结，等待管理员释放（待释放名额 ${outcome.heldSlots}）。`,
    );
  }
  const total = ctx.activity.listRegistrations(activityId).length;
  lines.push(
    `**当前报名**：${total}${fresh.capacity === undefined ? "" : ` / ${fresh.capacity}`}`,
  );
  return replyPrivately(
    ctx,
    request,
    renderCard({
      title: "取消报名",
      lines,
      footer: [
        `重新报名：/activity join ${codeOf(fresh)}`,
        ...(fresh.heldSlots > 0 && canManageActivity(ctx, userId, fresh)
          ? ["释放名额：管理卡上的「释放名额」按钮"]
          : []),
      ],
    }),
  );
}

// ------------------------------------------------- 卡片

/** 报名回执：只有本人看得到，可以带姓名 / 学号 / 班级。 */
function joinReceiptCard(
  activity: Activity,
  profile: UserProfile,
  ticket: string,
  {
    title,
    body,
    answers,
  }: { title: string; body: string; answers: readonly ActivityAnswer[] },
): RichMessage {
  return renderCard({
    title,
    lines: [
      `**结果**：${escapeCardText(body)}`,
      `**姓名**：${escapeCardText(profile.name)}`,
      `**学号**：${escapeCardText(profile.studentId)}`,
      `**班级**：${escapeCardText(profile.className)}`,
      ...answers
        .filter(({ answer }) => answer.length > 0)
        .map(
          ({ question, answer }) =>
            `**${escapeCardText(question)}**：${escapeCardText(answer)}`,
        ),
      `**当前报名**：${ticket}`,
      "",
      `取消报名：/activity quit ${codeOf(activity)}`,
    ],
  });
}

// ------------------------------------------------- 落点

function replyHere(card: CardResult): SignupReply {
  return { card, dm: "none" };
}

/** 群里操作 → 私信本人；私聊操作 → 原地回复。 */
async function replyPrivately(
  ctx: EnabledContext,
  { groupId, userId }: SignupRequest,
  card: RichMessage,
  ok = true,
): Promise<SignupReply> {
  if (groupId === undefined) {
    return replyHere(cardResult(card, ok));
  }
  return (await sendReceipt(ctx, userId, card))
    ? { card: cardResult(card, ok), dm: "delivered" }
    : replyHere(dmFailedCard(userId));
}

async function sendReceipt(
  ctx: EnabledContext,
  userId: string,
  card: RichMessage,
): Promise<boolean> {
  const sender = ctx.helpers.cardSender();
  if (!sender) {
    return false;
  }
  const sent = await sender.sendToUser(userId, card);
  if (sent.ok) {
    log.info("activity receipt DM delivered", { userId });
  } else {
    log.warn("activity group receipt DM failed", { userId, error: sent.detail });
  }
  return sent.ok;
}

/** 群内唯一的静默例外：只提示私信失败，**不含任何结果字段**。 */
function dmFailedCard(userId: string): CardResult {
  return renderResult(
    {
      title: "活动",
      lines: [`<@!${userId}>`, "私信发送失败，请先私聊机器人再试"],
    },
    false,
  );
}

function replyNotFound(
  ctx: EnabledContext,
  { groupId, userId, code }: SignupRequest,
): Promise<SignupReply> | SignupReply {
  return groupId === undefined
    ? replyHere(activityNotFoundCard(code))
    : dmEarlyFailure(ctx, userId, `活动不存在：${code ?? "（空短码）"}`);
}

/** 还没走到报名就失败（活动不存在 / 资料服务缺失）：尽力私信，不确认送达。 */
async function dmEarlyFailure(
  ctx: EnabledContext,
  userId: string,
  reason: string,
): Promise<SignupReply> {
  const card = renderCard({
    title: "活动操作",
    lines: [`**结果**：${escapeCardText(reason)}`],
  });
  await ctx.helpers.cardSender()?.sendToUser(userId, card).catch(() => undefined);
  return { card: cardResult(card, false), dm: "attempted" };
}

/** 报名未通过：原因可能包含班级 / 学院等个人资料，**绝不**回到群里。 */
async function replyJoinFailure(
  ctx: EnabledContext,
  request: SignupRequest,
  activity: Activity,
  reason: string,
): Promise<SignupReply> {
  const code = codeOf(activity);
  const card = renderCard({
    title: "报名未通过",
    lines: [
      `**活动**：${escapeCardText(activity.title)}（${code}）`,
      `**原因**：${escapeCardText(reason)}`,
    ],
    rows: [
      [{ ...viewButton("info", "查看详情", "activity", "info", code), style: 1 }],
    ],
  });
  if (request.groupId === undefined) {
    // 既有行为：私聊里除了原地回复，还会另外私信一张同样的卡
    await ctx.helpers.cardSender()?.sendToUser(request.userId, card);
  }
  return replyPrivately(ctx, request, card, false);
}
