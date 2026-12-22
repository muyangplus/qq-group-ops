import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import PageFeedback from "@/components/PageFeedback.vue";

describe("PageFeedback", () => {
  it("首次加载只说「加载中」，不说「没有数据」", () => {
    const wrapper = mount(PageFeedback, {
      props: { loading: true, empty: true, emptyText: "没有记录。" },
    });
    expect(wrapper.text()).toBe("加载中…");
  });

  it("有数据时刷新不出占位", () => {
    const wrapper = mount(PageFeedback, {
      props: { loading: true, empty: false, emptyText: "没有记录。" },
    });
    expect(wrapper.text()).toBe("");
  });

  it("加载失败只报错，不说「没有数据」", () => {
    const wrapper = mount(PageFeedback, {
      props: { error: "数据库不可用", empty: true, emptyText: "没有记录。" },
    });
    expect(wrapper.get("p.error").text()).toBe("数据库不可用");
    expect(wrapper.text()).not.toContain("没有记录");
  });
});
