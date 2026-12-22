import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h } from "vue";

import RecordList from "@/components/RecordList.vue";

describe("RecordList", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 22, 12) }));
  afterEach(() => vi.useRealTimers());

  const at = (day: number, hour: number): string => new Date(2026, 11, day, hour).toISOString();

  it("按天分组：同一天只出一次标题", () => {
    const wrapper = mount(RecordList, {
      props: {
        label: "记录",
        items: [at(22, 9), at(22, 1), at(21, 23), at(5, 8)],
        keyOf: (item: unknown) => String(item),
        dateOf: (item: unknown) => String(item),
      },
      slots: { default: () => h("span", "一条") },
    });
    expect(wrapper.findAll(".record-day").map((node) => node.text())).toEqual([
      "今天",
      "昨天",
      "12 月 5 日",
    ]);
    expect(wrapper.findAll(".record")).toHaveLength(4);
  });

  it("不给日期就不分组", () => {
    const wrapper = mount(RecordList, {
      props: { label: "记录", items: ["a"], keyOf: (item: unknown) => String(item) },
      slots: { default: () => h("span", "一条") },
    });
    expect(wrapper.find(".record-day").exists()).toBe(false);
  });
});
