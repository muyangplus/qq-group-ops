import { escapeCardText, renderCard, type CardButton } from "../../bot/cardTemplate.js";
import { actionButton } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { Activity, ActivityAnswer, ActivityService } from "./activity.js";
import { activityButton, code as codeOf } from "./activityCardsCore.js";
import { checkAnswer, packOptions, questionsVersion } from "./activitySignupForm.js";

/** 报名附加问题：一次问一道，选择题点按钮，填空题把指令填进输入框。 */

/** 收集到的答案；`missing` 是下一道还没答的题（下标），有它就还不能报名。 */
export interface CollectedAnswers {
  answers: ActivityAnswer[];
  missing: number | undefined;
}

/**
 * 合并「这次写在指令里的答案」与之前答过的草稿。
 *
 * `inline` 是 `/activity join #短码 答案1 | 答案2` 里按题目顺序写的答案，可以只写前几题；
 * 有一个不合格就抛错，前面合格的已经记下。
 */
export function collectAnswers(
  service: ActivityService,
  activity: Activity,
  userId: string,
  inline: string,
): CollectedAnswers {
  const { activityId, questions = [] } = activity;
  if (inline.trim().length > 0) {
    const parts = inline.split(/[|｜]/u);
    if (parts.length > questions.length) {
      throw new Error(`只有 ${questions.length} 道题，收到 ${parts.length} 个答案`);
    }
    for (const [index, part] of parts.entries()) {
      const question = questions[index]!;
      service.signupDrafts.set(
        activityId,
        userId,
        question.label,
        checkAnswer(question, part),
      );
    }
  }
  const draft = service.signupDrafts.get(activityId, userId);
  // 答题期间题目可能改过：草稿里的旧答案要能通过现在这道题的校验才算数
  const accepted = questions.map((question) => {
    const answer = draft.get(question.label);
    if (answer === undefined) {
      return undefined;
    }
    try {
      return checkAnswer(question, answer);
    } catch {
      return undefined;
    }
  });
  const missing = accepted.indexOf(undefined);
  return {
    answers: questions.flatMap(({ label }, index) => {
      const answer = accepted[index];
      return answer === undefined ? [] : [{ question: label, answer }];
    }),
    missing: missing < 0 ? undefined : missing,
  };
}

/** 问一道题的卡片（只发给报名人自己）。 */
export function questionCard(
  service: ActivityService,
  activity: Activity,
  userId: string,
  index: number,
  /** 上一次的答案为什么不行。 */
  problem?: string,
): RichMessage {
  const questions = activity.questions ?? [];
  const question = questions[index]!;
  const code = codeOf(activity);
  const version = questionsVersion(questions);
  const { answers } = collectAnswers(service, activity, userId, "");
  const choice = question.options.length > 0;

  const rows: CardButton[][] = packOptions(question.options).map((row) =>
    row.map((option) =>
      activityButton(
        `answer-${option}`,
        question.options[option]!,
        "answer",
        code,
        version,
        index,
        option,
      ),
    ),
  );
  if (!choice) {
    rows.push([
      actionButton("answer", "填写", `/activity answer ${code} ${index + 1} `, {
        style: 1,
        fillOnly: true,
      }),
    ]);
  }
  if (question.optional) {
    rows.push([activityButton("skip", "跳过", "answer", code, version, index, "skip")]);
  }
  return renderCard({
    title: `报名问题 ${index + 1} / ${questions.length}`,
    lines: [
      `**活动**：${escapeCardText(activity.title)}（${code}）`,
      ...answers
        .filter(({ answer }) => answer.length > 0)
        .map(({ question: label, answer }) => `${escapeCardText(label)}：${escapeCardText(answer)}`),
      "",
      ...(problem === undefined ? [] : [`⚠️ ${escapeCardText(problem)}`]),
      `**${escapeCardText(question.label)}**${question.optional ? "（选填）" : ""}`,
      choice
        ? question.options.map((option) => escapeCardText(option)).join(" / ")
        : "点「填写」，在输入框里补上答案再发送。",
    ],
    rows,
    footer: [
      `答完才算报名成功。也可以发送：/activity answer ${code} ${index + 1} <答案>`,
    ],
  });
}
