import { answerColumns, buildFormCsv } from "../../modules/forms/formExport.js";
import type { CollectForm } from "../../modules/forms/form.js";
import type { FormService } from "../../modules/forms/formService.js";
import { formatQuestions } from "../../modules/activity/activitySignupForm.js";
import type {
  AdminApiFormItem,
  AdminApiFormResult,
  AdminApiFormsReaders,
  AdminApiFormsWriters,
} from "../contract/index.js";
import { notFound } from "../errors.js";
import { orBadRequest, requireService, type AdminApiBackendContext } from "./context.js";

export function createFormsBackend(
  ctx: AdminApiBackendContext,
): AdminApiFormsReaders & AdminApiFormsWriters {
  const { deps, entities, audit, requireGroupAdmin } = ctx;

  const requireForms = (): FormService =>
    requireService(deps.forms, "收集表未装配（只读巡检模式 / 缺少数据库）。");

  const itemOf = (service: FormService, form: CollectForm): AdminApiFormItem => ({
    code: `#${form.code}`,
    groupId: form.groupId,
    group: entities.group(form.groupId),
    title: form.title,
    intro: form.intro,
    questions: formatQuestions(form.questions),
    open: service.isOpen(form),
    count: service.countOf(form.code),
    createdBy: entities.user(form.createdBy),
    createdAt: form.createdAt.toISOString(),
    endsAt: form.endsAt.toISOString(),
    closedAt: form.closedAt?.toISOString(),
  });

  /** 找到这张表，并确认操作者是它所在群的群管理员。 */
  const requireForm = (
    code: string,
    actorId: string,
    action: string,
  ): { service: FormService; form: CollectForm } => {
    const service = requireForms();
    const form = service.find(code);
    if (!form) {
      throw notFound("没有这张收集表，可能已经删除。");
    }
    requireGroupAdmin(actorId, form.groupId, action);
    return { service, form };
  };

  const resultOf = (
    service: FormService,
    form: CollectForm,
    message: string,
    ok = true,
  ): AdminApiFormResult => ({ ok, message, form: itemOf(service, form) });

  return {
    forms: async (group) => {
      const service = requireForms();
      return {
        items: service.list(group).map((form) => itemOf(service, form)),
        retentionDays: service.retentionDays,
      };
    },

    form: async (code) => {
      const service = requireForms();
      const form = service.find(code);
      if (!form) {
        return undefined;
      }
      const submissions = service.submissionsOf(form.code);
      const columns = answerColumns(form, submissions);
      return {
        form: itemOf(service, form),
        columns,
        submissions: submissions.map((submission) => ({
          userId: submission.userId,
          user: entities.user(submission.userId),
          answers: columns.map(
            (column) =>
              submission.answers.find(({ question }) => question === column)
                ?.answer ?? "",
          ),
          updatedAt: submission.updatedAt.toISOString(),
        })),
      };
    },

    createForm: async ({ groupId, actorId, ...input }) => {
      const service = requireForms();
      requireGroupAdmin(actorId, groupId, "新建收集表");
      const form = orBadRequest(() => service.create(groupId, input, actorId));
      return resultOf(service, form, "已新建，还没发到群里。");
    },

    updateForm: async ({ code, actorId, ...input }) => {
      const { service, form } = requireForm(code, actorId, "修改收集表");
      const updated = orBadRequest(() => service.update(form, input, actorId));
      return resultOf(service, updated, "已保存。");
    },

    sendForm: async ({ code, actorId }) => {
      const { service, form } = requireForm(code, actorId, "发送收集表");
      const sent = await service.send(form, actorId);
      return resultOf(service, form, sent.text, sent.ok);
    },

    closeForm: async ({ code, actorId }) => {
      const { service, form } = requireForm(code, actorId, "停止收集表");
      const closed = service.close(form, actorId);
      return resultOf(
        service,
        closed ?? form,
        closed ? "已停止收集。" : "这张表之前就停止了。",
      );
    },

    removeForm: async ({ code, actorId }) => {
      const { service, form } = requireForm(code, actorId, "删除收集表");
      service.remove(form, actorId);
      return { ok: true, message: `已删除「${form.title}」和收到的内容。` };
    },

    exportFormCsv: async ({ code, full, actorId }) => {
      const { service, form } = requireForm(code, actorId, "导出收集表");
      const submissions = service.submissionsOf(form.code);
      audit({
        groupId: form.groupId,
        actorId,
        action: "admin_api:form_export",
        reason: `收集表=#${form.code} 行=${submissions.length} 含个人信息=${full ? "是" : "否"}`,
      });
      return {
        filename: `form-${form.code}.csv`,
        csv: buildFormCsv({
          form,
          submissions,
          full,
          userLabel: (userId) => entities.user(userId).label,
        }),
        rows: submissions.length,
        full,
      };
    },
  };
}
