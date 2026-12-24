import { computed, ref, type ComputedRef, type Ref } from "vue";

import { useTask } from "@/composables/useTask";

export interface PagedListOptions<T> {
  pageSize: number;
  /** 拉一页；筛选条件由调用方在这里读自己的 refs。 */
  fetch: (paging: {
    page: number;
    pageSize: number;
  }) => Promise<{ items: T[]; total: number }>;
  /**
   * 发请求前的检查：返回一句话 = 不发请求、清空列表并显示这句话
   * （例如「你没有够权限的群」，省得先撞一次 400）。
   */
  guard?: () => string | undefined;
}

export interface PagedList<T> {
  items: Ref<T[]>;
  total: Ref<number>;
  page: Ref<number>;
  totalPages: ComputedRef<number>;
  loading: Ref<boolean>;
  error: Ref<string>;
  /** 按当前页码与筛选重新拉取（写操作之后也用它，筛选与页码都保留）。 */
  load: () => Promise<void>;
  /** 筛选变了：回第 1 页再拉（否则会停在新结果里不存在的页码上，显示成空表）。 */
  search: () => Promise<void>;
  goto: (page: number) => Promise<void>;
}

/** 列表页共用的「加载 + 错误 + 翻页」。 */
export function usePagedList<T>(options: PagedListOptions<T>): PagedList<T> {
  const items = ref([]) as Ref<T[]>;
  const total = ref(0);
  const page = ref(1);
  const error = ref("");
  const task = useTask((text) => {
    error.value = text;
  });
  const totalPages = computed(() =>
    Math.max(1, Math.ceil(total.value / options.pageSize)),
  );

  /** 最近一次请求的序号：快速切换筛选时，先发后到的旧结果直接丢掉。 */
  let latest = 0;

  async function load(): Promise<void> {
    const current = ++latest;
    const blocked = options.guard?.();
    if (blocked !== undefined) {
      error.value = blocked;
      items.value = [];
      total.value = 0;
      return;
    }
    await task.run(async () => {
      const result = await options
        .fetch({ page: page.value, pageSize: options.pageSize })
        .catch((cause: unknown) => {
          // 旧请求失败了也不管：别把新结果盖上一句错误
          if (current !== latest) {
            return undefined;
          }
          throw cause;
        });
      if (result === undefined || current !== latest) {
        return;
      }
      const lastPage = Math.max(1, Math.ceil(result.total / options.pageSize));
      if (result.items.length === 0 && page.value > lastPage) {
        // 最后一页的都处理完了：退到还有内容的那页，不显示成「没有了」
        page.value = lastPage;
        await load();
        return;
      }
      items.value = result.items;
      total.value = result.total;
      error.value = "";
    });
  }

  async function goto(next: number): Promise<void> {
    page.value = Math.min(Math.max(1, next), totalPages.value);
    await load();
  }

  return {
    items,
    total,
    page,
    totalPages,
    loading: task.pending,
    error,
    load,
    search: () => goto(1),
    goto,
  };
}
