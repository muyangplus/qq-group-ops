import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import ModalDialog from "@/components/ModalDialog.vue";

describe("ModalDialog", () => {
  it("确认失败的原因显示在弹窗里；打开前就有的旧错误不带进来", async () => {
    const wrapper = mount(ModalDialog, {
      props: { open: false, title: "确认？", error: "列表加载失败" },
    });
    await wrapper.setProps({ open: true });
    expect(wrapper.find(".error").exists()).toBe(false);

    await wrapper.findAll("button")[1]!.trigger("click");
    await wrapper.setProps({ error: "官方接口拒绝" });
    expect(wrapper.get(".error").text()).toBe("官方接口拒绝");

    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    expect(wrapper.find(".error").exists()).toBe(false);
  });
});
