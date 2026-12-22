import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { nextTick } from "vue";

import QueueBoard from "@/components/QueueBoard.vue";
import { saveLook } from "@/lib/theme";

const items = ["甲", "乙", "丙"];
const slots = {
  who: ({ item }: { item: string }) => `谁：${item}`,
  text: ({ item }: { item: string }) => `理由：${item}`,
  facts: ({ item }: { item: string }) => `编号：${item}`,
};

function press(key: string, target: EventTarget = document.body): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

function mountBoard() {
  return mount(QueueBoard<string>, {
    props: { items, keyOf: (item: string) => item, label: "申请" },
    slots,
    attachTo: document.body,
  });
}

describe("QueueBoard 两种外观", () => {
  afterEach(() => {
    saveLook("sky");
    localStorage.clear();
    document.body.innerHTML = "";
  });

  it("浅蓝卡片：一条一张卡，快捷键不起作用", () => {
    const wrapper = mountBoard();
    expect(wrapper.findAll(".request")).toHaveLength(3);
    press("a");
    expect(wrapper.emitted("accept")).toBeUndefined();
    wrapper.unmount();
  });

  it("黑白双栏：上下键换条，A / R 作用在选中的那条；输入时和弹窗打开时不抢键", async () => {
    saveLook("mono");
    const wrapper = mountBoard();
    expect(wrapper.get(".detail").text()).toContain("编号：甲");

    press("ArrowDown");
    await nextTick();
    expect(wrapper.get(".detail").text()).toContain("编号：乙");
    press("a");
    press("R");
    expect(wrapper.emitted("accept")).toEqual([["乙"]]);
    expect(wrapper.emitted("reject")).toEqual([["乙"]]);

    const input = document.body.appendChild(document.createElement("input"));
    press("a", input);
    const dialog = document.body.appendChild(document.createElement("dialog"));
    dialog.setAttribute("open", "");
    press("a");
    expect(wrapper.emitted("accept")).toHaveLength(1);
    wrapper.unmount();
  });

  it("处理完的那条消失后，停在同一位置的下一条；处理的是最后一条就退回上一条", async () => {
    saveLook("mono");
    const wrapper = mountBoard();
    await wrapper.findAll(".entry")[1]!.trigger("click");
    await wrapper.setProps({ items: ["甲", "丙"] });
    expect(wrapper.get(".detail").text()).toContain("编号：丙");
    await wrapper.setProps({ items: ["甲"] });
    expect(wrapper.get(".detail").text()).toContain("编号：甲");
    wrapper.unmount();
  });
});
