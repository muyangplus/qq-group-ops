import { afterEach, describe, expect, it, vi } from "vitest";

import { applyTheme, saveTheme, themeChoice } from "@/lib/theme";

const current = (): string | undefined => document.documentElement.dataset["theme"];

describe("界面明暗", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("没选过就跟随系统", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    applyTheme();
    expect(themeChoice()).toBe("auto");
    expect(current()).toBe("dark");
  });

  it("手动选的记在本机并盖过系统；选回跟随系统就清掉", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    saveTheme("light");
    expect(themeChoice()).toBe("light");
    expect(current()).toBe("light");

    saveTheme("auto");
    expect(localStorage.length).toBe(0);
    expect(current()).toBe("dark");
  });
});
