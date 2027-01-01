import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session";
import { stubFetch } from "@/test/fetch";
import SettingsView from "@/views/SettingsView.vue";

/** 配置页：只能从几个值里选的项给下拉框，存着的值不在选项里时也要看得见。 */
function mirrorSetting(value: string): Record<string, unknown> {
  return {
    key: "downloadMirror",
    envKey: "DOWNLOAD_MIRROR",
    label: "下载镜像",
    unit: "",
    value,
    display: value,
    source: "override",
    envBacked: false,
    choices: [
      { value: "auto", label: "自动（选择最快的线路）" },
      { value: "m.example.cn", label: "甲" },
    ],
  };
}

async function openEditor(value: string) {
  setActivePinia(createPinia());
  useSessionStore().identity = {
    userId: "boss",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    permissions: { platformLevel: 240, groups: [] },
  };
  const stub = stubFetch((call) =>
    call.method === "PUT"
      ? { body: { ok: true, setting: mirrorSetting("m.example.cn") } }
      : { body: { settings: [mirrorSetting(value)], env: [], issues: [] } },
  );
  const wrapper = mount(SettingsView);
  await flushPromises();
  await wrapper.findAll("button").find((button) => button.text() === "修改")!.trigger("click");
  return { stub, wrapper };
}

describe("SettingsView", () => {
  it("下载镜像用下拉框选，保存选中的代号", async () => {
    const { stub, wrapper } = await openEditor("auto");
    try {
      const select = wrapper.get("select");
      expect(select.findAll("option").map((option) => option.text())).toEqual([
        "自动（选择最快的线路）",
        "甲",
      ]);
      await select.setValue("m.example.cn");
      await wrapper.findAll("button").find((button) => button.text() === "保存")!.trigger("click");
      await flushPromises();
      expect(stub.calls.at(-1)?.body).toEqual({ key: "downloadMirror", value: "m.example.cn" });
    } finally {
      stub.restore();
    }
  });

  it("存着的镜像已不在清单里：仍列出来并标明", async () => {
    const { stub, wrapper } = await openEditor("gone.example.cn");
    try {
      expect(wrapper.get("select").text()).toContain("gone.example.cn（已失效）");
    } finally {
      stub.restore();
    }
  });
});
