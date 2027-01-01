import { renderCard } from "../../bot/cardTemplate.js";
import {
  cardFromText,
  formatError,
  viewButton,
  type CardResult,
} from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import {
  checkAnswer,
  collectDraftAnswers,
  questionsVersion,
} from "../activity/activitySignupForm.js";
import type { CollectForm } from "./form.js";
import { FORM_NAMESPACE, formQuestionCard, submissionCard } from "./formCards.js";
import type { FormService } from "./formService.js";

/** 填表（指令与按钮共用）。返回的卡片带个人信息，只能发给本人。 */

const card = (rich: RichMessage, ok = true): CardResult => ({
  ok,
  text: rich.text,
  rich,
});

const failure = (text: string): CardResult => ({
  ...cardFromText("填表", text),
  ok: false,
});

/** 开始或接着填；已经交过又没在重填的，显示交过的内容。 */
export function openForm(
  service: FormService,
  form: CollectForm,
  userId: string,
): CardResult {
  const submission = service.submissionBy(form.code, userId);
  const drafting = service.drafts.get(form.code, userId).size > 0;
  if (submission && !(drafting && service.isOpen(form))) {
    return card(
      submissionCard(form, submission, {
        open: service.isOpen(form),
        title: "你已填写该收集表",
      }),
    );
  }
  return advance(service, form, userId);
}

/** 重填：从第一题开始，答完才覆盖原来的内容。 */
export function refillForm(
  service: FormService,
  form: CollectForm,
  userId: string,
): CardResult {
  service.drafts.delete(form.code, userId);
  return advance(service, form, userId);
}

/**
 * 回答一道题，然后问下一题，答完就交。
 *
 * `version` 是按钮带的题目指纹；题目改过就不收旧按钮的答案，按新题目重新问。
 */
export function answerForm(
  service: FormService,
  form: CollectForm,
  userId: string,
  input: { index: number; answer: string; version?: string | undefined },
): CardResult {
  const { questions } = form;
  const question = questions[input.index];
  if (input.version === undefined || input.version === questionsVersion(questions)) {
    if (!question) {
      return failure(`题号必须为 1–${questions.length}。`);
    }
    try {
      service.assertOpen(form);
      const answer = checkAnswer(question, input.answer);
      service.drafts.set(form.code, userId, question.label, answer);
    } catch (error) {
      return service.isOpen(form)
        ? ask(service, form, userId, input.index, formatError(error))
        : failure(formatError(error));
    }
  }
  return advance(service, form, userId);
}

export function withdrawForm(
  service: FormService,
  form: CollectForm,
  userId: string,
): CardResult {
  return service.withdraw(form, userId)
    ? cardFromText("填表", "已撤回，你填写的内容已删除。")
    : failure("你未填写过该收集表。");
}

/** 我填过的表；只发给本人。 */
export function filledFormsCard(
  service: FormService,
  userId: string,
  usage: string,
): CardResult {
  const forms = service.filledBy(userId).slice(0, 5);
  return card(
    renderCard({
      title: "我填写的收集表",
      lines:
        forms.length === 0
          ? ["暂无填写记录。", "", ...usage.split("\n")]
          : forms.map((form, index) => `${index + 1}. ${form.title}（#${form.code}）`),
      rows: [
        forms.map((form, index) =>
          viewButton(
            `form-${index}`,
            String(index + 1),
            FORM_NAMESPACE,
            "open",
            form.code,
          ),
        ),
      ],
    }),
  );
}

function advance(
  service: FormService,
  form: CollectForm,
  userId: string,
): CardResult {
  try {
    service.assertOpen(form);
    const collected = collectDraftAnswers(
      service.drafts,
      form.code,
      userId,
      form.questions,
    );
    if (collected.missing !== undefined) {
      return ask(service, form, userId, collected.missing);
    }
    const submission = service.submit(form, userId, collected.answers);
    return card(submissionCard(form, submission, { open: true, title: "已提交" }));
  } catch (error) {
    return failure(formatError(error));
  }
}

function ask(
  service: FormService,
  form: CollectForm,
  userId: string,
  index: number,
  problem?: string,
): CardResult {
  const collected = collectDraftAnswers(
    service.drafts,
    form.code,
    userId,
    form.questions,
  );
  return card(
    formQuestionCard(form, collected, index, service.retentionDays, problem),
    problem === undefined,
  );
}
