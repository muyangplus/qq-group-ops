import {
  cardFromText,
  formatError,
  normalize,
  type CardResult,
  type CommandResult,
} from "../../bot/commandKit.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import { PermissionLevel } from "../../kernel/enums.js";
import type { FormsContext } from "./context.js";
import type { CollectForm } from "./form.js";
import { formListCard, formManageCard } from "./formCards.js";
import {
  answerForm,
  filledFormsCard,
  openForm,
  withdrawForm,
} from "./formFillCommands.js";
import type { FormService } from "./formService.js";

const FILL_USAGE = [
  "填写（私信机器人）：",
  "  /form fill <#编号>            开始填写，或查看已填写的内容",
  "  /form withdraw <#编号>        撤回已填写的内容",
  "  /form mine                   我填写的收集表",
].join("\n");

export const FORM_USAGE = [
  FILL_USAGE,
  "管理（本群群管理员）：",
  "  /form new 标题 | 题目；题目              新建，默认收集 7 天",
  "  /form new 标题 | 组别=A组/B组；备注（选填） | 截止 3天",
  "  /form                        本群的收集表",
  "  /form send <#编号>            将填写入口发送到群",
  "  /form close <#编号>           停止收集",
  "  /form <群号|#群短码> <动作> …   在私信中指定群（仅管理一个群时可省略）",
].join("\n");

type FormAction =
  | "fill"
  | "answer"
  | "withdraw"
  | "mine"
  | "list"
  | "new"
  | "show"
  | "send"
  | "close";

const ACTIONS: ReadonlyMap<string, FormAction> = new Map([
  ["fill", "fill"],
  ["填写", "fill"],
  ["answer", "answer"],
  ["withdraw", "withdraw"],
  ["撤回", "withdraw"],
  ["mine", "mine"],
  ["我的", "mine"],
  ["list", "list"],
  ["列表", "list"],
  ["new", "new"],
  ["add", "new"],
  ["新建", "new"],
  ["show", "show"],
  ["查看", "show"],
  ["send", "send"],
  ["发送", "send"],
  ["close", "close"],
  ["停止", "close"],
]);

/** 列表最多列几张：一行放得下的序号按钮数。 */
const LIST_LIMIT = 5;

const failure = (text: string): CommandResult => ({ ok: false, text });

const NOT_FOUND = "该编号的收集表不存在，可能已删除。";

/** `/form`：成员填表，群管理员新建和管理。看内容和导出只在管理后台。 */
export async function handleForm(
  ctx: FormsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const service = ctx.forms;
  if (!service) {
    return failure("信息收集表未启用。");
  }
  const action = ACTIONS.get(normalize(parts[1]));
  switch (action) {
    case "fill":
    case "answer":
    case "withdraw":
    case "mine":
      return ctx.helpers.privateOnly(
        groupId,
        userId,
        memberCard(service, userId, action, parts.slice(2)),
      );
    case "show":
    case "send":
    case "close":
      return manageForm(ctx, service, userId, action, parts[2]);
    default:
      return groupAction(ctx, service, { groupId, userId, args: parts.slice(1) });
  }
}

function memberCard(
  service: FormService,
  userId: string,
  action: "fill" | "answer" | "withdraw" | "mine",
  [code, index, ...answer]: readonly string[],
): CardResult {
  if (action === "mine") {
    return filledFormsCard(service, userId, FILL_USAGE);
  }
  const form = service.find(code);
  if (!form) {
    return { ...cardFromText("填表", `${NOT_FOUND}\n\n${FILL_USAGE}`), ok: false };
  }
  switch (action) {
    case "fill":
      return openForm(service, form, userId);
    case "withdraw":
      return withdrawForm(service, form, userId);
    case "answer":
      return answerForm(service, form, userId, {
        index: /^\d{1,2}$/u.test(index ?? "") ? Number(index) - 1 : -1,
        answer: answer.join(" "),
      });
  }
}

/** 看、发、停一张表（指令与按钮共用）；权限按这张表所在的群判断。 */
export async function manageForm(
  ctx: FormsContext,
  service: FormService,
  userId: string,
  action: "show" | "send" | "close",
  code: string | undefined,
): Promise<CardResult> {
  const form = service.find(code);
  if (!form) {
    return { ...cardFromText("收集表", NOT_FOUND), ok: false };
  }
  if (!canManage(ctx, userId, form.groupId)) {
    return {
      ...cardFromText("收集表", "权限不足：收集表由本群群管理员管理。"),
      ok: false,
    };
  }
  if (action === "send") {
    const sent = await service.send(form, userId);
    return manageCard(service, form, sent.text, sent.ok);
  }
  if (action === "close") {
    const closed = service.close(form, userId);
    return manageCard(
      service,
      closed ?? form,
      closed ? "已停止收集。" : "该收集表此前已停止。",
    );
  }
  return manageCard(service, form);
}

function manageCard(
  service: FormService,
  form: CollectForm,
  notice?: string,
  ok = true,
): CardResult {
  const rich = formManageCard(form, {
    open: service.isOpen(form),
    count: service.countOf(form.code),
    ...(notice === undefined ? {} : { notice }),
  });
  return { ok, text: rich.text, rich };
}

/** 列表与新建：先定是哪个群。 */
function groupAction(
  ctx: FormsContext,
  service: FormService,
  request: { groupId: string | undefined; userId: string; args: readonly string[] },
): CommandResult {
  const { groupId, userId } = request;
  let { args } = request;
  let target = groupId;
  if (groupId === undefined) {
    const startsWithAction = ACTIONS.has(normalize(args[0]));
    const named = startsWithAction
      ? undefined
      : ctx.helpers.resolveTargetGroupId(undefined, args[0]);
    if (named !== undefined) {
      target = named;
      args = args.slice(1);
    } else {
      const scope = resolveGroupScope(ctx.helpers, {
        groupId,
        userId,
        args: startsWithAction ? [] : args,
        level: PermissionLevel.GroupAdmin,
        title: "收集表",
        command: "/form",
        intro: () =>
          startsWithAction
            ? "你管理多个群，请在操作前填写群号，或先选择群："
            : "请选择要管理收集表的群：",
      });
      if (scope.kind === "card") {
        return { ...scope.card, ok: !startsWithAction };
      }
      target = scope.kind === "group" ? scope.groupId : undefined;
    }
  }
  if (target === undefined) {
    // 普通成员私信 `/form`：给填表的说明和自己填过的
    return args.length === 0
      ? filledFormsCard(service, userId, FILL_USAGE)
      : failure(FORM_USAGE);
  }
  if (!canManage(ctx, userId, target)) {
    return failure("权限不足：收集表由本群群管理员管理。");
  }
  const [word, ...rest] = args;
  switch (word === undefined ? "list" : ACTIONS.get(normalize(word))) {
    case "list": {
      const rich = formListCard(
        service
          .list(target)
          .slice(0, LIST_LIMIT)
          .map((form) => ({
            form,
            open: service.isOpen(form),
            count: service.countOf(form.code),
          })),
        FORM_USAGE,
      );
      return { ok: true, text: rich.text, rich };
    }
    case "new":
      try {
        const form = service.createFromText(target, rest.join(" "), userId);
        return manageCard(service, form, "已新建，尚未发送到群。");
      } catch (error) {
        return failure(`${formatError(error)}\n\n${FORM_USAGE}`);
      }
    default:
      return failure(FORM_USAGE);
  }
}

function canManage(ctx: FormsContext, userId: string, groupId: string): boolean {
  return ctx.permissions.meetsInGroup(
    userId,
    groupId,
    PermissionLevel.GroupAdmin,
  );
}
