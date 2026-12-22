import { ref, type Ref } from "vue";

import { errorText } from "@/lib/errors";

export interface Task {
  /** 正在跑：按钮禁用 / 「加载中…」用它。 */
  pending: Ref<boolean>;
  /** 跑一次；失败时把原因交给 `onError`，不往外抛。 */
  run: (work: () => Promise<void>) => Promise<void>;
}

/**
 * 一次异步动作的外壳：置忙 → 执行 → 出错时给出人话原因 → 复位。
 *
 * 成功之后做什么（清错误、关弹窗、刷新列表）写在 `work` 里：各动作不一样，
 * 藏进这里反而看不出顺序。`onError` 通常是页面的 `error`，也可以是回执。
 */
export function useTask(onError: (text: string) => void): Task {
  const pending = ref(false);
  /** 同时在跑的次数：前一次先结束时不提前复位。 */
  let running = 0;

  async function run(work: () => Promise<void>): Promise<void> {
    running += 1;
    pending.value = true;
    try {
      await work();
    } catch (error) {
      onError(errorText(error));
    } finally {
      running -= 1;
      pending.value = running > 0;
    }
  }

  return { pending, run };
}
