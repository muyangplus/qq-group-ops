import { inject, watch, type Ref } from "vue";
import { routerKey, type LocationQuery } from "vue-router";

type FilterRef = Ref<string> | Ref<number>;

export interface QuerySyncOptions {
  /** 地址变了（在本页又点了一次菜单、点了带条件的链接）：筛选已经换好，重新拉一次。 */
  reload: () => unknown;
  /** 各项能选什么；地址里写了别的就当没写，免得下拉框一片空白。 */
  allowed?: Readonly<Record<string, readonly string[]>>;
}

/**
 * 把筛选和页码写进地址：点进一个人再返回，还停在刚才那一页；刷新和收藏也留得住。
 *
 * 在 `setup` 里、第一次请求之前调用；地址里有的值直接写进各个 ref。只写和默认不同的项，
 * 用 `replace`，所以改筛选不会多出一步「后退」。`group` 没写就不动：换页面时由 `scope` 记着。
 */
export function useQuerySync(
  filters: Readonly<Record<string, FilterRef>>,
  { reload, allowed }: QuerySyncOptions,
): void {
  const router = inject(routerKey, null);
  if (!router) {
    return;
  }
  const { path } = router.currentRoute.value;
  const names = Object.keys(filters);
  const defaults = Object.fromEntries(
    names.map((name) => [name, name === "group" ? "" : filters[name]!.value]),
  );

  const current = (): string => JSON.stringify(names.map((name) => filters[name]!.value));

  function apply(query: LocationQuery): void {
    for (const name of names) {
      const target = filters[name]! as Ref<string | number>;
      const raw = query[name];
      if (typeof raw !== "string") {
        if (name !== "group") {
          target.value = defaults[name]!;
        }
      } else if (typeof defaults[name] === "number") {
        const value = Number(raw);
        target.value = Number.isInteger(value) && value > 0 ? value : defaults[name]!;
      } else if (allowed?.[name]?.includes(raw) ?? true) {
        target.value = raw;
      }
    }
  }

  apply(router.currentRoute.value.query);
  /** 地址和筛选上一次对得上时的样子：自己写地址引起的变化不用再拉一次。 */
  let settled = current();

  watch(
    () => names.map((name) => filters[name]!.value),
    () => {
      const route = router.currentRoute.value;
      if (route.path !== path || current() === settled) {
        return;
      }
      settled = current();
      const query = { ...route.query };
      for (const name of names) {
        const value = filters[name]!.value;
        if (value === defaults[name]) {
          delete query[name];
        } else {
          query[name] = String(value);
        }
      }
      void router.replace({ query, hash: route.hash });
    },
  );

  watch(
    () => router.currentRoute.value,
    (route) => {
      if (route.path !== path) {
        return;
      }
      apply(route.query);
      if (current() !== settled) {
        settled = current();
        void reload();
      }
    },
  );
}
