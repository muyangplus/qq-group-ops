import type { FormInput } from "../../modules/forms/form.js";
import type { AdminApiEntityRef } from "../entityRef.js";
import type { AdminApiCsvExport } from "./common.js";

/** 一张信息收集表（`GET /api/forms`，本群群管 130）；不带填写内容。 */
export interface AdminApiFormItem {
  /** 编号（含 `#`）。 */
  code: string;
  groupId: string;
  group: AdminApiEntityRef;
  title: string;
  intro: string;
  /** 题目原文（`组别=A组/B组；备注（选填）`），改题目时原样回填。 */
  questions: string;
  /** 还在收集。 */
  open: boolean;
  /** 收到几份。 */
  count: number;
  createdBy: AdminApiEntityRef;
  createdAt: string;
  endsAt: string;
  /** 提前停止的时间。 */
  closedAt?: string | undefined;
}

export interface AdminApiFormsView {
  items: AdminApiFormItem[];
  /** 停止收集几天后自动删除；`<= 0` = 不自动删。 */
  retentionDays: number;
}

/** 一张表收到的内容。 */
export interface AdminApiFormDetail {
  form: AdminApiFormItem;
  /** 题目，与每份 `answers` 按位置对应。 */
  columns: string[];
  submissions: Array<{
    userId: string;
    user: AdminApiEntityRef;
    answers: string[];
    updatedAt: string;
  }>;
}

export interface AdminApiFormResult {
  ok: boolean;
  message: string;
  form: AdminApiFormItem;
}

/** 收集表：读端点的数据源。 */
export interface AdminApiFormsReaders {
  forms?: ((group: string | undefined) => Promise<AdminApiFormsView>) | undefined;
  /** 没有这张表时返回 `undefined`。 */
  form?: ((code: string) => Promise<AdminApiFormDetail | undefined>) | undefined;
}

/** 收集表：写操作，都要这张表所在群的群管 130。 */
export interface AdminApiFormsWriters {
  createForm(
    input: FormInput & { groupId: string; actorId: string },
  ): Promise<AdminApiFormResult>;
  updateForm(
    input: FormInput & { code: string; actorId: string },
  ): Promise<AdminApiFormResult>;
  /** 把填写入口发到群里（**真实发送**）。 */
  sendForm(input: { code: string; actorId: string }): Promise<AdminApiFormResult>;
  closeForm(input: { code: string; actorId: string }): Promise<AdminApiFormResult>;
  /** 连同填写内容一起删，不能恢复。 */
  removeForm(input: {
    code: string;
    actorId: string;
  }): Promise<{ ok: boolean; message: string }>;
  /** 默认脱敏；`full` 才带填写人和填空题的内容。 */
  exportFormCsv(input: {
    code: string;
    full: boolean;
    actorId: string;
  }): Promise<AdminApiCsvExport>;
}
