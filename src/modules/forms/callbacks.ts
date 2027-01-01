import type {
  CallbackDefinition,
  CallbackRequest,
} from "../../bot/botModule.js";
import { cardFromText, type CardResult } from "../../bot/commandKit.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { FormsContext } from "./context.js";
import { FORM_NAMESPACE } from "./formCards.js";
import { manageForm } from "./formCommands.js";
import {
  answerForm,
  openForm,
  refillForm,
  withdrawForm,
} from "./formFillCommands.js";
import type { FormService } from "./formService.js";

/**
 * 收集表按钮：
 * - 成员：`cb:form:open|again|withdraw:<编号>`、`cb:form:answer:<编号>:<题目指纹>:<题号>:<选项 | skip>`；
 * - 群管理员：`cb:form:show|send|stop:<编号>`。
 *
 * 群里只有 `open` 一个入口，结果一律走私信。
 */
async function renderFormCallback(
  ctx: FormsContext,
  request: CallbackRequest,
): Promise<RichMessage | undefined> {
  const { action, args, groupId, userId } = request;
  const service = ctx.forms;
  if (!service) {
    return undefined;
  }
  if (action === "show" || action === "send" || action === "stop") {
    return (
      await manageForm(
        ctx,
        service,
        userId,
        action === "stop" ? "close" : action,
        args[0],
      )
    ).rich;
  }
  const card = memberAction(service, action, args, userId);
  if (!card) {
    return undefined;
  }
  const result = await ctx.helpers.privateOnly(groupId, userId, card);
  if (result.silent) {
    return undefined;
  }
  return result.rich ?? cardFromText("填表", result.text).rich;
}

function memberAction(
  service: FormService,
  action: string,
  args: readonly string[],
  userId: string,
): CardResult | undefined {
  const [code, version = "", index, choice] = args;
  const form = service.find(code);
  if (!form) {
    return cardFromText("填表", "这张表已经删除了。");
  }
  switch (action) {
    case "open":
      return openForm(service, form, userId);
    case "again":
      return refillForm(service, form, userId);
    case "withdraw":
      return withdrawForm(service, form, userId);
    case "answer": {
      const at = Number(index);
      return answerForm(service, form, userId, {
        index: at,
        answer:
          choice === "skip"
            ? ""
            : (form.questions[at]?.options[Number(choice)] ?? ""),
        version,
      });
    }
    default:
      return undefined;
  }
}

/** 有等价指令的动作。`open` 是群里给成员点的，`answer` 一题一点，都留着回调。 */
const MANUAL_VERBS: ReadonlyMap<string, string> = new Map([
  ["show", "show"],
  ["send", "send"],
  ["stop", "close"],
  ["withdraw", "withdraw"],
]);

export const formCallbacks = (ctx: FormsContext): CallbackDefinition[] => [
  {
    namespace: FORM_NAMESPACE,
    health: "form",
    manualCommand: (action, [code = ""]) => {
      const verb = MANUAL_VERBS.get(action);
      return verb && `/form ${verb} #${code}`;
    },
    render: (request) => renderFormCallback(ctx, request),
  },
];
