import { reactive, ref } from "vue";

import { adminApi, type AdminApiNotifySubscriptionItem } from "@/api/admin";
import { errorText } from "@/lib/errors";
import { useSessionStore } from "@/stores/session";

/**
 * 订阅关系列表的状态（只读，平台超管 240）：筛选 + 分页。
 *
 * 由通知页持有而不是放进表格组件：话题表要先加载完，再查订阅。
 */
export function useSubscriptions() {
  const session = useSessionStore();
  const pageSize = 20;

  const items = ref<AdminApiNotifySubscriptionItem[]>([]);
  const total = ref(0);
  const page = ref(1);
  /** 筛选：话题（空 = 全部）+ 「只看收不到的」。 */
  const topic = ref("");
  const ineligibleOnly = ref(false);
  const error = ref("");

  /** 非超管**连请求都不发**（服务端也会 403）：订阅是别人的个人偏好。 */
  async function load(nextPage: number): Promise<void> {
    if (!session.isSuperAdmin) {
      return;
    }
    try {
      const view = await adminApi.notifySubscriptions({
        ...(topic.value.length > 0 ? { topic: topic.value } : {}),
        ...(ineligibleOnly.value ? { ineligible: true } : {}),
        page: nextPage,
        pageSize,
      });
      items.value = view.items;
      total.value = view.total;
      page.value = view.page;
      error.value = "";
    } catch (err) {
      error.value = errorText(err);
    }
  }

  return reactive({ items, total, page, pageSize, topic, ineligibleOnly, error, load });
}

export type SubscriptionList = ReturnType<typeof useSubscriptions>;
