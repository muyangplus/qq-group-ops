import { defineStore } from "pinia";

/**
 * 最近一次手动选的群：换页面时接着用，不必每页重选。
 *
 * 只记用户自己选的（`GroupSelect` 里写入），页面替人选的默认群不算；
 * 刷新页面就忘掉，避免换账号后停在别人的群上。
 */
export const useScopeStore = defineStore("scope", {
  state: () => ({
    /** `undefined` = 还没选过；空串 = 选的是「全部群」。 */
    group: undefined as string | undefined,
  }),

  getters: {
    /** 记住的群在这一页可选就用它，否则用这一页自己的默认值。 */
    initial:
      (state) =>
      (options: readonly string[], fallback: string): string =>
        state.group !== undefined && options.includes(state.group)
          ? state.group
          : fallback,
  },
});
