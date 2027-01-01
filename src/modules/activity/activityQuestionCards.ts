import { escapeCardText, renderCard, type CardButton } from "../../bot/cardTemplate.js";
import { actionButton } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { Activity, ActivityAnswer, ActivityService } from "./activity.js";
import { activityButton, code as codeOf } from "./activityCardsCore.js";
import {
  collectDraftAnswers,
  packOptions,
  questionsVersion,
  type ActivityQuestion,
  type CollectedAnswers,
} from "./activitySignupForm.js";

/** 报名附加问题：一次问一道，选择题点按钮，填空题把指令填进输入框。 */

/** 报名用：`inline` 是 `/activity join #短码 答案1 | 答案2` 里写的答案。 */
export function collectAnswers(
  service: ActivityService,
  activity: Activity,
  userId: string,
  inline: string,
): CollectedAnswers {
  return collectDraftAnswers(
    service.signupDrafts,
    activity.activityId,
    userId,
    activity.questions ?? [],
    inline,
  );
}

export interface QuestionCardInput {
  /** 标题前缀，后面接「1 / 3」。 */
  title: string;
  /** 题目上方的说明行（已转义）。 */
  heading: readonly string[];
  questions: readonly ActivityQuestion[];
  index: number;
  /** 已经答过的，列在题目上方。 */
  answers: readonly ActivityAnswer[];
  /** 上一次的答案为什么不行。 */
  problem?: string | undefined;
  /** 选项按钮与「跳过」按钮。 */
  choiceButton: (id: string, label: string, choice: number | "skip") => CardButton;
  /** 填空题填进输入框的指令，后面直接接答案。 */
  answerCommand: string;
  footer: readonly string[];
}

/** 问一道题：选择题点按钮，填空题把指令填进输入框（报名和信息收集表共用）。 */
export function renderQuestionCard(input: QuestionCardInput): RichMessage {
  const { questions, index, problem, choiceButton, answerCommand } = input;
  const question = questions[index]!;
  const choice = question.options.length > 0;
  const rows: CardButton[][] = packOptions(question.options).map((row) =>
    row.map((option) =>
      choiceButton(`answer-${option}`, question.options[option]!, option),
    ),
  );
  if (!choice) {
    rows.push([
      actionButton("answer", "填写", answerCommand, { style: 1, fillOnly: true }),
    ]);
  }
  if (question.optional) {
    rows.push([choiceButton("skip", "跳过", "skip")]);
  }
  return renderCard({
    title: `${input.title} ${index + 1} / ${questions.length}`,
    lines: [
      ...input.heading,
      ...answerLines(input.answers),
      "",
      ...(problem === undefined ? [] : [`⚠️ ${escapeCardText(problem)}`]),
      `**${escapeCardText(question.label)}**${question.optional ? "（选填）" : ""}`,
      choice
        ? question.options.map((option) => escapeCardText(option)).join(" / ")
        : "点击「填写」，在输入框中补充答案后发送。",
    ],
    rows,
    footer: input.footer,
  });
}

/** 答过的题，一行一道；跳过的不列。 */
export function answerLines(answers: readonly ActivityAnswer[]): string[] {
  return answers
    .filter(({ answer }) => answer.length > 0)
    .map(({ question, answer }) => `${escapeCardText(question)}：${escapeCardText(answer)}`);
}

/** 问一道报名附加问题（只发给报名人自己）。 */
export function questionCard(
  service: ActivityService,
  activity: Activity,
  userId: string,
  index: number,
  problem?: string,
): RichMessage {
  const questions = activity.questions ?? [];
  const code = codeOf(activity);
  const version = questionsVersion(questions);
  const answerCommand = `/activity answer ${code} ${index + 1} `;
  return renderQuestionCard({
    title: "报名问题",
    heading: [`**活动**：${escapeCardText(activity.title)}（${code}）`],
    questions,
    index,
    answers: collectAnswers(service, activity, userId, "").answers,
    problem,
    choiceButton: (id, label, choice) =>
      activityButton(id, label, "answer", code, version, index, choice),
    answerCommand,
    footer: [`回答全部问题后报名才会生效。也可发送：${answerCommand}<答案>`],
  });
}
