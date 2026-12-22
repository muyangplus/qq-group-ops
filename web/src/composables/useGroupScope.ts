import { computed, ref, type ComputedRef, type Ref } from "vue";

import { useScopeStore } from "@/stores/scope";
import { useSessionStore } from "@/stores/session";

export interface GroupScope {
  /** 登录者有权限的全部群（内部 id，发给后端的就是它）。 */
  groupIds: ComputedRef<string[]>;
  /** 其中够某个群内档位的群。 */
  groupsAt: (level: number) => string[];
  /** 群的展示文本（群号 → 短码 → 完整 id）。 */
  groupLabel: (groupId: string) => string;
}

/** 群下拉与「默认选哪个群」共用的取数口径。 */
export function useGroupScope(): GroupScope {
  const session = useSessionStore();
  const groupIds = computed(() =>
    (session.identity?.permissions?.groups ?? []).map((group) => group.groupId),
  );
  return {
    groupIds,
    groupsAt: (level) =>
      groupIds.value.filter((groupId) => session.levelIn(groupId) >= level),
    groupLabel: (groupId) => session.groupLabelIn(groupId),
  };
}

export interface RequiredGroupFilter {
  groupFilter: Ref<string>;
  ensureGroup: () => string | undefined;
}

/**
 * 「平台超管可以看全量，其余人必须选一个自己够 `level` 的群」的群筛选
 * （审计 / 处罚 / 申诉 / 投递共用）。
 *
 * `ensureGroup()` 在发请求前调用：非超管没选群时替他选第一个够格的群
 * （服务端不带 `?group=` 会回 400）；一个都没有时返回 `blockedText`。
 */
export function useRequiredGroupFilter(
  level: number,
  blockedText: string,
): RequiredGroupFilter {
  const session = useSessionStore();
  const { groupsAt } = useGroupScope();
  const options = session.isSuperAdmin ? ["", ...groupsAt(level)] : groupsAt(level);
  const groupFilter = ref(useScopeStore().initial(options, ""));

  function ensureGroup(): string | undefined {
    if (session.isSuperAdmin || groupFilter.value !== "") {
      return undefined;
    }
    const first = groupsAt(level)[0];
    if (first === undefined) {
      return blockedText;
    }
    groupFilter.value = first;
    return undefined;
  }

  return { groupFilter, ensureGroup };
}
