import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import { usePagedList } from "@/composables/usePagedList";

/** 列表页共用的加载 / 错误 / 翻页：审计、处罚、待审批、活动、投递都靠它。 */
describe("usePagedList", () => {
  const page = (total: number) => async (): Promise<{ items: string[]; total: number }> => ({
    items: ["a"],
    total,
  });

  it("翻页夹在 1..总页数之间，按页码与页大小请求", async () => {
    const fetch = vi.fn(page(45));
    const list = usePagedList<string>({ pageSize: 20, fetch });
    await list.load();
    expect(list.totalPages.value).toBe(3);

    await list.goto(99);
    expect(list.page.value).toBe(3);
    await list.goto(0);
    expect(list.page.value).toBe(1);
    expect(fetch.mock.calls.map(([paging]: unknown[]) => paging)).toEqual([
      { page: 1, pageSize: 20 },
      { page: 3, pageSize: 20 },
      { page: 1, pageSize: 20 },
    ]);
  });

  it("search 回到第 1 页，load 保留当前页", async () => {
    const list = usePagedList<string>({ pageSize: 20, fetch: page(45) });
    await list.load();
    await list.goto(2);
    await list.load();
    expect(list.page.value).toBe(2);
    await list.search();
    expect(list.page.value).toBe(1);
  });

  it("失败：显示服务端原因、保留旧数据；下次成功清掉错误", async () => {
    let failing = false;
    const list = usePagedList<string>({
      pageSize: 20,
      fetch: async () => {
        if (failing) {
          throw new ApiError(403, "forbidden", "权限不足");
        }
        return { items: ["a"], total: 1 };
      },
    });
    await list.load();
    failing = true;
    await list.load();
    expect(list.error.value).toBe("权限不足");
    expect(list.items.value).toEqual(["a"]);
    expect(list.loading.value).toBe(false);

    failing = false;
    await list.load();
    expect(list.error.value).toBe("");
  });

  it("快速切换筛选：先发后到的旧结果不覆盖新结果，也不提前结束「加载中」", async () => {
    const replies: Array<(items: string[]) => void> = [];
    const list = usePagedList<string>({
      pageSize: 20,
      fetch: () =>
        new Promise((resolve) => {
          replies.push((items) => resolve({ items, total: items.length }));
        }),
    });
    const first = list.load();
    const second = list.load();
    replies[1]?.(["新"]);
    await second;
    expect(list.loading.value).toBe(true);
    replies[0]?.(["旧"]);
    await first;

    expect(list.items.value).toEqual(["新"]);
    expect(list.loading.value).toBe(false);
  });

  it("旧请求后来失败了，不把新结果盖上一句错误", async () => {
    const replies: Array<{ ok: () => void; fail: () => void }> = [];
    const list = usePagedList<string>({
      pageSize: 20,
      fetch: () =>
        new Promise((resolve, reject) => {
          replies.push({
            ok: () => resolve({ items: ["新"], total: 1 }),
            fail: () => reject(new ApiError(500, "internal", "出错了")),
          });
        }),
    });
    const first = list.load();
    const second = list.load();
    replies[1]?.ok();
    await second;
    replies[0]?.fail();
    await first;

    expect(list.items.value).toEqual(["新"]);
    expect(list.error.value).toBe("");
  });

  it("guard 拦下时不发请求，清空列表并显示原因", async () => {
    const fetch = vi.fn(page(1));
    let blocked: string | undefined;
    const list = usePagedList<string>({ pageSize: 20, fetch, guard: () => blocked });
    await list.load();
    blocked = "没有够权限的群";
    await list.load();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(list.items.value).toEqual([]);
    expect(list.total.value).toBe(0);
    expect(list.error.value).toBe("没有够权限的群");
  });

  it("最后一页的都处理完了：退到还有内容的那页，不显示成「没有了」", async () => {
    let total = 41;
    const list = usePagedList<string>({
      pageSize: 20,
      fetch: async ({ page: at }) => ({ items: (at - 1) * 20 < total ? ["a"] : [], total }),
    });
    await list.load();
    await list.goto(3);
    total = 40;
    await list.load();
    expect(list.page.value).toBe(2);
    expect(list.items.value).toEqual(["a"]);
  });
});
