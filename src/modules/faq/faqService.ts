import { randomBytes } from "node:crypto";

import { WriteQueue } from "../../infra/db/writeQueue.js";
import { compact, matchFaqs } from "./faqMatcher.js";
import type { PrivateFaq, PrivateFaqRepository } from "./faqRepository.js";

export type { PrivateFaq } from "./faqRepository.js";

export const MAX_FAQS = 100;
export const MAX_FAQ_QUESTION = 60;
export const MAX_FAQ_ANSWER = 1_500;
export const MAX_FAQ_KEYWORDS = 20;
export const MAX_FAQ_KEYWORD = 20;
/** 单个字太容易碰巧出现，不能当关键词。 */
const MIN_FAQ_KEYWORD = 2;

export interface PrivateFaqInput {
  question: string;
  keywords: readonly string[];
  answer: string;
  enabled: boolean;
}

export interface PrivateFaqServiceOptions {
  repository?: PrivateFaqRepository | undefined;
  queue?: WriteQueue | undefined;
  now?: (() => Date) | undefined;
}

/**
 * 私信常见问答：平台超管在后台写，成员私信提问时机器人按文字匹配回复。
 *
 * 内存为准、改动写穿落库；权限与审计由管理 API 负责。提问的内容不保存、不进日志。
 */
export class PrivateFaqService {
  private faqs: PrivateFaq[] = [];
  private readonly repository: PrivateFaqRepository | undefined;
  private readonly queue: WriteQueue;
  private readonly now: () => Date;

  public constructor(options: PrivateFaqServiceOptions = {}) {
    this.repository = options.repository;
    this.queue = options.queue ?? new WriteQueue();
    this.now = options.now ?? (() => new Date());
  }

  public async load(): Promise<void> {
    this.faqs = (await this.repository?.findAll()) ?? [];
  }

  /** 全部问答，先建的在前。 */
  public list(): PrivateFaq[] {
    return [...this.faqs];
  }

  /** 成员看得到的问答。 */
  public listEnabled(): PrivateFaq[] {
    return this.faqs.filter((faq) => faq.enabled);
  }

  public find(id: string): PrivateFaq | undefined {
    return this.faqs.find((faq) => faq.id === id);
  }

  public match(message: string): PrivateFaq[] {
    return matchFaqs(this.listEnabled(), message);
  }

  /** @throws 内容不合规或已经满了时抛中文原因。 */
  public create(input: PrivateFaqInput, actorId: string): PrivateFaq {
    if (this.faqs.length >= MAX_FAQS) {
      throw new Error(`最多 ${MAX_FAQS} 条问答，请先删除不使用的问答。`);
    }
    const at = this.now().toISOString();
    const faq: PrivateFaq = {
      id: randomBytes(6).toString("hex"),
      ...this.checked(input),
      createdAt: at,
      updatedBy: actorId,
      updatedAt: at,
    };
    this.faqs = [...this.faqs, faq];
    this.save(faq);
    return faq;
  }

  /** 只改传了的字段；这条不存在时返回 `undefined`。 */
  public update(
    id: string,
    patch: Partial<PrivateFaqInput>,
    actorId: string,
  ): PrivateFaq | undefined {
    const current = this.find(id);
    if (!current) {
      return undefined;
    }
    const updated: PrivateFaq = {
      ...current,
      ...this.checked({ ...current, ...patch }, id),
      updatedBy: actorId,
      updatedAt: this.now().toISOString(),
    };
    this.faqs = this.faqs.map((faq) => (faq.id === id ? updated : faq));
    this.save(updated);
    return updated;
  }

  public remove(id: string): PrivateFaq | undefined {
    const removed = this.find(id);
    if (removed) {
      this.faqs = this.faqs.filter((faq) => faq.id !== id);
      this.enqueue("private_faqs.remove", (repository) =>
        repository.remove(id),
      );
    }
    return removed;
  }

  private save(faq: PrivateFaq): void {
    this.enqueue("private_faqs.save", (repository) => repository.save(faq));
  }

  private enqueue(
    label: string,
    write: (repository: PrivateFaqRepository) => Promise<void>,
  ): void {
    const { repository } = this;
    if (repository) {
      this.queue.enqueue(label, () => write(repository));
    }
  }

  private checked(
    input: PrivateFaqInput,
    selfId?: string,
  ): Pick<PrivateFaq, "question" | "keywords" | "answer" | "enabled"> {
    const question = input.question.replace(/\s+/gu, " ").trim();
    if (compact(question).length === 0) {
      throw new Error("问题不能为空。");
    }
    if (question.length > MAX_FAQ_QUESTION) {
      throw new Error(`问题最多 ${MAX_FAQ_QUESTION} 个字。`);
    }
    const same = this.faqs.find(
      (faq) => faq.id !== selfId && compact(faq.question) === compact(question),
    );
    if (same) {
      throw new Error(`问答「${same.question}」已存在，请直接修改该条。`);
    }
    const answer = input.answer.replace(/\r\n?/gu, "\n").trim();
    if (answer.length === 0) {
      throw new Error("回答不能为空。");
    }
    if (answer.length > MAX_FAQ_ANSWER) {
      throw new Error(`回答最多 ${MAX_FAQ_ANSWER} 个字。`);
    }
    return {
      question,
      keywords: checkedKeywords(input.keywords),
      answer,
      enabled: input.enabled,
    };
  }
}

function checkedKeywords(raw: readonly string[]): string[] {
  const unique = new Map<string, string>();
  for (const item of raw) {
    const keyword = item.replace(/\s+/gu, " ").trim();
    const key = compact(keyword);
    if (keyword.length === 0 || unique.has(key)) {
      continue;
    }
    if (key.length < MIN_FAQ_KEYWORD) {
      throw new Error(`关键词「${keyword}」过短，至少 ${MIN_FAQ_KEYWORD} 个字。`);
    }
    if (keyword.length > MAX_FAQ_KEYWORD) {
      throw new Error(`关键词「${keyword}」过长，最多 ${MAX_FAQ_KEYWORD} 个字。`);
    }
    unique.set(key, keyword);
  }
  if (unique.size > MAX_FAQ_KEYWORDS) {
    throw new Error(`一条问答最多 ${MAX_FAQ_KEYWORDS} 个关键词。`);
  }
  return [...unique.values()];
}
