import { randomUUID } from "node:crypto";

import {
  SILENCED_DETAIL,
  type RichMessageSender,
} from "../../bot/richMessages.js";
import type { WriteQueue } from "../../infra/db/writeQueue.js";
import { AuditStatus } from "../../kernel/enums.js";
import { getLogger } from "../../kernel/logger.js";
import {
  SignupDrafts,
  type ActivityAnswer,
} from "../activity/activitySignupForm.js";
import type { AuditLog } from "../audit/audit.js";
import {
  reserveGlobalCode,
  seedGlobalCode,
  SHORT_CODE_LENGTH,
} from "../identity/shortCodes.js";
import {
  checkForm,
  parseFormDraft,
  type CollectForm,
  type FormInput,
  type FormSubmission,
} from "./form.js";
import { formCard } from "./formCards.js";
import type { FormRepository } from "./formRepository.js";

const log = getLogger("forms");

/** 每个群同时在收的表数上限。 */
export const MAX_OPEN_FORMS_PER_GROUP = 10;
/** 一张表最多收多少份：拿到编号的人都能填，不设上限会被刷。 */
export const MAX_SUBMISSIONS_PER_FORM = 5_000;

export interface FormServiceOptions {
  repository?: FormRepository | undefined;
  queue?: WriteQueue | undefined;
  sender: Pick<RichMessageSender, "sendToGroup">;
  audit?: AuditLog | undefined;
  /** 截止后保留几天；`<= 0` = 不自动删除。 */
  retentionDays?: (() => number) | undefined;
  now?: () => Date;
}

/** 信息收集表：内存为准、写穿透落库；每人每张表一份，截止前可以重填或撤回。 */
export class FormService {
  /** 还没交的答案，只在内存里。 */
  public readonly drafts = new SignupDrafts();
  private readonly forms = new Map<string, CollectForm>();
  /** 收集表短码 → 用户 → 填写内容。 */
  private readonly submissions = new Map<string, Map<string, FormSubmission>>();
  private readonly now: () => Date;

  public constructor(private readonly options: FormServiceOptions) {
    this.now = options.now ?? (() => new Date());
  }

  public async load(): Promise<void> {
    // 匿名化之后也会重新加载：草稿里可能有那个人的内容
    this.drafts.clear();
    const { repository } = this.options;
    if (!repository) {
      return;
    }
    const forms = await repository.findForms();
    const submissions = await repository.findSubmissions();
    this.forms.clear();
    this.submissions.clear();
    for (const form of forms) {
      seedGlobalCode(form.code);
      this.forms.set(form.code, form);
      this.submissions.set(form.code, new Map());
    }
    for (const submission of submissions) {
      this.submissions
        .get(submission.formCode)
        ?.set(submission.userId, submission);
    }
  }

  /** 按短码找（`#` 可有可无，不分大小写）。 */
  public find(code: string | undefined): CollectForm | undefined {
    return this.forms.get((code ?? "").trim().replace(/^#/u, "").toUpperCase());
  }

  /** 收集中的在前，各自按新到旧；不传群就是全部。 */
  public list(groupId?: string): CollectForm[] {
    return [...this.forms.values()]
      .filter((form) => groupId === undefined || form.groupId === groupId)
      .sort(
        (left, right) =>
          Number(this.isOpen(right)) - Number(this.isOpen(left)) ||
          right.createdAt.getTime() - left.createdAt.getTime(),
      );
  }

  public isOpen(form: CollectForm): boolean {
    return form.closedAt === undefined && this.now() < form.endsAt;
  }

  public get retentionDays(): number {
    return this.options.retentionDays?.() ?? 0;
  }

  /** 这张表收到的内容，先交的在前。 */
  public submissionsOf(code: string): FormSubmission[] {
    return [...(this.submissions.get(code)?.values() ?? [])];
  }

  public countOf(code: string): number {
    return this.submissions.get(code)?.size ?? 0;
  }

  public submissionBy(
    code: string,
    userId: string,
  ): FormSubmission | undefined {
    return this.submissions.get(code)?.get(userId);
  }

  /** 这个人填过的表，新的在前。 */
  public filledBy(userId: string): CollectForm[] {
    return this.list().filter(
      (form) => this.submissionBy(form.code, userId) !== undefined,
    );
  }

  /** @throws 内容不合规，或这个群在收的表太多。 */
  public create(
    groupId: string,
    input: FormInput,
    actorId: string,
  ): CollectForm {
    this.assertRoom(groupId);
    const createdAt = this.now();
    const form: CollectForm = {
      code: reserveGlobalCode(SHORT_CODE_LENGTH),
      groupId,
      ...checkForm(input, createdAt),
      createdBy: actorId,
      createdAt,
    };
    this.submissions.set(form.code, new Map());
    this.save(form);
    this.audit(form, actorId, "form_create", `新建收集表「${form.title}」`);
    return form;
  }

  /**
   * 按指令的写法新建（`标题 | 题目 | 截止 3天`）。
   *
   * @throws 同 `create`。
   */
  public createFromText(
    groupId: string,
    text: string,
    actorId: string,
  ): CollectForm {
    return this.create(groupId, parseFormDraft(text, this.now()), actorId);
  }

  /**
   * 改内容或截止时间；已经停止的，改成将来的截止时间就重新开始收。
   *
   * @throws 内容不合规，或重新开始时这个群在收的表太多。
   */
  public update(
    form: CollectForm,
    input: FormInput,
    actorId: string,
  ): CollectForm {
    const checked = checkForm(input, this.now());
    if (!this.isOpen(form)) {
      this.assertRoom(form.groupId);
    }
    const updated: CollectForm = { ...form, ...checked, closedAt: undefined };
    this.save(updated);
    this.audit(updated, actorId, "form_update", `修改收集表「${updated.title}」`);
    return updated;
  }

  /** 提前停止收集；已经停止的返回 `undefined`。 */
  public close(form: CollectForm, actorId: string): CollectForm | undefined {
    if (!this.isOpen(form)) {
      return undefined;
    }
    const closed: CollectForm = { ...form, closedAt: this.now() };
    this.save(closed);
    this.audit(closed, actorId, "form_close", `停止收集「${closed.title}」`);
    return closed;
  }

  /** 连同收到的内容一起删，不能恢复。 */
  public remove(form: CollectForm, actorId: string): void {
    const count = this.countOf(form.code);
    this.drop(form.code);
    this.audit(
      form,
      actorId,
      "form_remove",
      `删除收集表「${form.title}」和 ${count} 份填写内容`,
    );
  }

  /** 把填写入口发到群里；返回发送结果的说明。 */
  public async send(
    form: CollectForm,
    actorId: string,
  ): Promise<{ ok: boolean; text: string }> {
    if (!this.isOpen(form)) {
      return { ok: false, text: "该收集表已停止收集，请先修改截止时间后再发送。" };
    }
    const sent = await this.options.sender.sendToGroup(
      form.groupId,
      formCard(form),
    );
    const delivered = sent.ok && sent.mode !== "none";
    if (sent.outcomeUnknown === true || delivered) {
      this.audit(form, actorId, "form_send", `把收集表「${form.title}」发送到群`);
    }
    if (sent.outcomeUnknown === true) {
      return {
        ok: false,
        text: "未收到 QQ 的响应，无法确定是否发送成功。请先在群内确认，如未收到再重新发送。",
      };
    }
    if (delivered) {
      return { ok: true, text: "已发送到群，成员点击「填写」后在私信中回答。" };
    }
    log.warn("form card not delivered", {
      groupId: form.groupId,
      error: sent.detail,
    });
    return {
      ok: false,
      text:
        sent.detail === SILENCED_DETAIL
          ? "机器人处于静默状态，未发送。"
          : `发送失败：${sent.detail}`,
    };
  }

  /** @throws 已经停止收集，或收满了。 */
  public submit(
    form: CollectForm,
    userId: string,
    answers: readonly ActivityAnswer[],
  ): FormSubmission {
    this.assertOpen(form);
    const entries = this.submissions.get(form.code)!;
    const previous = entries.get(userId);
    if (!previous && entries.size >= MAX_SUBMISSIONS_PER_FORM) {
      throw new Error("该收集表的份数已达上限，请联系群管理员。");
    }
    const at = this.now();
    const submission: FormSubmission = {
      formCode: form.code,
      userId,
      answers,
      submittedAt: previous?.submittedAt ?? at,
      updatedAt: at,
    };
    entries.set(userId, submission);
    this.drafts.delete(form.code, userId);
    this.enqueue("form.submit", (repository) =>
      repository.saveSubmission(submission),
    );
    return submission;
  }

  /** 本人撤回（停止收集之后也可以）；没填过返回 `false`。 */
  public withdraw(form: CollectForm, userId: string): boolean {
    this.drafts.delete(form.code, userId);
    const removed = this.submissions.get(form.code)?.delete(userId) ?? false;
    if (removed) {
      this.enqueue("form.withdraw", (repository) =>
        repository.removeSubmission(form.code, userId),
      );
    }
    return removed;
  }

  /** @throws 已经停止收集。 */
  public assertOpen(form: CollectForm): void {
    const current = this.forms.get(form.code);
    if (!current || !this.isOpen(current)) {
      throw new Error("该收集表已停止收集。");
    }
  }

  /** 删掉早就停止的表和填写内容；返回删除的表数。 */
  public async pruneOlderThan(cutoff: Date): Promise<number> {
    const expired = [...this.forms.values()].filter(
      ({ closedAt, endsAt }) => (closedAt ?? endsAt) < cutoff,
    );
    for (const { code } of expired) {
      this.drop(code);
    }
    if (expired.length > 0) {
      await this.options.queue?.flush();
    }
    return expired.length;
  }

  private assertRoom(groupId: string): void {
    const open = this.list(groupId).filter((form) => this.isOpen(form));
    if (open.length >= MAX_OPEN_FORMS_PER_GROUP) {
      throw new Error(
        `本群已有 ${open.length} 张收集表正在收集，请先停止其中一张。`,
      );
    }
  }

  private save(form: CollectForm): void {
    this.forms.set(form.code, form);
    this.enqueue("form.save", (repository) => repository.saveForm(form));
  }

  private drop(code: string): void {
    this.forms.delete(code);
    this.submissions.delete(code);
    this.enqueue("form.remove", (repository) => repository.removeForm(code));
  }

  private enqueue(
    label: string,
    task: (repository: FormRepository) => Promise<void>,
  ): void {
    const { repository, queue } = this.options;
    if (repository) {
      queue?.enqueue(label, () => task(repository));
    }
  }

  private audit(
    form: CollectForm,
    actorId: string,
    action: string,
    reason: string,
  ): void {
    this.options.audit?.append({
      recordId: randomUUID(),
      groupId: form.groupId,
      actorId,
      action,
      status: AuditStatus.Executed,
      reason: `${reason}（#${form.code}）`,
      createdAt: this.now(),
    });
  }
}
