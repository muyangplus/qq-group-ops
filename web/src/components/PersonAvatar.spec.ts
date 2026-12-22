import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import EntityLabel from "@/components/EntityLabel.vue";
import PersonAvatar from "@/components/PersonAvatar.vue";

const person = {
  kind: "user" as const,
  officialId: "u1",
  label: "10002",
  externalId: "10002",
  nickname: "小明",
  avatarUrl: "https://example.com/a.png",
};

describe("PersonAvatar", () => {
  it("加载失败时退回昵称首字，换了人再重新试", async () => {
    const wrapper = mount(PersonAvatar, { props: { id: "u1", entity: person } });
    expect(wrapper.get("img").attributes("referrerpolicy")).toBe("no-referrer");
    await wrapper.get("img").trigger("error");
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.text()).toBe("小");

    await wrapper.setProps({
      id: "u2",
      entity: { ...person, officialId: "u2", avatarUrl: "https://example.com/b.png" },
    });
    expect(wrapper.find("img").exists()).toBe(true);
  });

  it("没有 entity 时和以前一样用名字首字", () => {
    const wrapper = mount(PersonAvatar, { props: { id: "u1", name: "张三" } });
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.text()).toBe("张");
  });
});

describe("EntityLabel 的昵称", () => {
  it("昵称在前、号码在后，详情里也有昵称；头像要显式打开", async () => {
    const wrapper = mount(EntityLabel, { props: { entity: person, fallback: "u1" } });
    expect(wrapper.text()).toMatch(/^小明\s*10002/u);
    expect(wrapper.get(".entity-label").text()).toBe("10002");
    expect(wrapper.get(".entity-details").text()).toContain("QQ 昵称");
    expect(wrapper.find("img").exists()).toBe(false);
    await wrapper.setProps({ avatar: true });
    expect(wrapper.find("img").exists()).toBe(true);
  });
});
