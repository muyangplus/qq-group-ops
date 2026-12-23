import { randomUUID } from "node:crypto";

import type { WriteQueue } from "../../infra/db/writeQueue.js";
import {
  type GroupConfigStore,
  type PersistedConfigField,
  type RuleEditor,
  type RuleFieldChange,
  type RuleFieldState,
  sameFieldState,
} from "./groupConfig.js";
import { LIST_FIELDS } from "./groupConfigCore.js";
import type { RuleChange, RuleChangeRepository } from "./ruleChangeRepository.js";

/** 每个群最多留这么多条，更早的删掉：一条可能带着整份词表。 */
export const RULE_HISTORY_MAX = 100;

/** 现在改回去会怎样。 */
export interface RuleRevertPlan {
  /** 要改的字段和改成什么。 */
  readonly targets: ReadonlyMap<PersistedConfigField, RuleFieldState>;
  /** 后来又改过的字段：不动，免得盖掉后面的改动。 */
  readonly conflicts: readonly PersistedConfigField[];
}

/**
 * 规则改动记录：谁、什么时候、把哪几项从什么改成什么，以及改回去。
 *
 * 记录里有关键词和正则原文，只能给后台看，不能发到群里。
 */
export class RuleHistoryService {
  private readonly changes = new Map<string, RuleChange[]>();

  public constructor(
    private readonly configStore: GroupConfigStore,
    private readonly repository?: RuleChangeRepository,
    private readonly queue?: WriteQueue,
    private readonly now: () => Date = () => new Date(),
  ) {
    configStore.onChange(({ groupId, editor, fields }) =>
      this.record(groupId, editor, fields),
    );
  }

  public async load(): Promise<void> {
    if (!this.repository) {
      return;
    }
    this.changes.clear();
    for (const change of await this.repository.findAll()) {
      this.listOf(change.groupId).push(change);
    }
  }

  /** 从新到旧。 */
  public list(groupId: string): RuleChange[] {
    return [...(this.changes.get(groupId) ?? [])].reverse();
  }

  public find(groupId: string, changeId: string): RuleChange | undefined {
    return this.changes.get(groupId)?.find((change) => change.changeId === changeId);
  }

  public planRevert({ groupId, fields }: RuleChange): RuleRevertPlan {
    const states = this.configStore.fieldStates(groupId);
    const targets = new Map<PersistedConfigField, RuleFieldState>();
    const conflicts: PersistedConfigField[] = [];
    for (const change of fields) {
      const current = states.get(change.field);
      if (!current || sameFieldState(current, change.before)) {
        continue;
      }
      const target = revertField(change, current);
      if (target === undefined) {
        conflicts.push(change.field);
      } else if (!sameFieldState(target, current)) {
        targets.set(change.field, target);
      }
    }
    return { targets, conflicts };
  }

  /** 改回去；这次改回本身也会记一条，可以再改回来。 */
  public revert(change: RuleChange, actorId: string): RuleRevertPlan {
    const plan = this.planRevert(change);
    if (plan.targets.size > 0) {
      this.configStore.restoreFields(change.groupId, plan.targets, {
        actorId,
        revertOf: change.changeId,
      });
    }
    return plan;
  }

  public async pruneOlderThan(cutoff: Date): Promise<number> {
    let removed = 0;
    for (const [groupId, changes] of this.changes) {
      const kept = changes.filter((change) => change.at >= cutoff);
      removed += changes.length - kept.length;
      this.changes.set(groupId, kept);
    }
    if (removed > 0) {
      await this.repository?.deleteOlderThan(cutoff);
    }
    return removed;
  }

  private record(
    groupId: string,
    editor: RuleEditor,
    fields: readonly RuleFieldChange[],
  ): void {
    const change: RuleChange = {
      changeId: randomUUID(),
      groupId,
      actorId: editor.actorId,
      at: this.now(),
      revertOf: editor.revertOf ?? "",
      fields,
    };
    const changes = this.listOf(groupId);
    changes.push(change);
    this.write("rule-change.save", (repository) => repository.save(change));
    for (const { changeId } of changes.splice(0, changes.length - RULE_HISTORY_MAX)) {
      this.write("rule-change.trim", (repository) => repository.remove(changeId));
    }
  }

  private write(
    label: string,
    task: (repository: RuleChangeRepository) => Promise<void>,
  ): void {
    const { repository } = this;
    if (repository) {
      this.queue?.enqueue(label, () => task(repository));
    }
  }

  private listOf(groupId: string): RuleChange[] {
    const existing = this.changes.get(groupId);
    if (existing) {
      return existing;
    }
    const created: RuleChange[] = [];
    this.changes.set(groupId, created);
    return created;
  }
}

/** 改回去之后应该是什么；后来又改过、没法只撤这一次的，返回 `undefined`。 */
function revertField(
  { field, before, after }: RuleFieldChange,
  current: RuleFieldState,
): RuleFieldState | undefined {
  if (sameFieldState(current, after)) {
    return before;
  }
  // 名单类：只撤掉这一次加的、补回这一次删的，后来加减的都留着
  if (!current.own || !(LIST_FIELDS as readonly string[]).includes(field)) {
    return undefined;
  }
  const [was, became, now] = [before, after, current].map(
    (state) => state.value as readonly string[],
  ) as [readonly string[], readonly string[], readonly string[]];
  const added = new Set(became.filter((item) => !was.includes(item)));
  const dropped = was.filter((item) => !became.includes(item));
  const value = [...new Set([...now.filter((item) => !added.has(item)), ...dropped])].sort();
  return { own: true, value };
}
