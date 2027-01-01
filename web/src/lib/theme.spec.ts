import { afterEach, describe, expect, it, vi } from "vitest";

import { applyTheme, look, palette, saveLook, savePalette, saveTheme, themeChoice } from "@/lib/theme";

const current = (): string | undefined => document.documentElement.dataset["theme"];

describe("界面明暗", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("未选过就跟随系统", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    applyTheme();
    expect(themeChoice()).toBe("auto");
    expect(current()).toBe("dark");
  });

  it("手动选的记在本机并盖过系统；选回跟随系统就清除", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    saveTheme("light");
    expect(themeChoice()).toBe("light");
    expect(current()).toBe("light");

    saveTheme("auto");
    expect(localStorage.length).toBe(0);
    expect(current()).toBe("dark");
  });
});

describe("界面外观", () => {
  afterEach(() => {
    saveLook("sky");
    localStorage.clear();
  });

  it("默认浅蓝卡片；切换后立即生效并记在本机，不影响明暗", () => {
    saveTheme("dark");
    expect(look.value).toBe("sky");

    saveLook("mono");
    expect(look.value).toBe("mono");
    expect(document.documentElement.dataset["look"]).toBe("mono");
    expect(current()).toBe("dark");
    expect(localStorage.getItem("look")).toBe("mono");
  });
});

describe("换样子时不卡", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    savePalette("calm");
    localStorage.clear();
  });

  it("切换那一下关闭过渡，画完再恢复；连着点时等最后一次", () => {
    let frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    const nextFrame = (): void => {
      const due = frames;
      frames = [];
      due.forEach((callback) => callback(0));
    };
    const switching = (): boolean => document.documentElement.classList.contains("switching");

    savePalette("vivid");
    expect(switching()).toBe(true);
    nextFrame();
    savePalette("calm");
    nextFrame();
    expect(switching()).toBe(true);
    nextFrame();
    expect(switching()).toBe(false);
  });
});

describe("界面配色", () => {
  afterEach(() => {
    savePalette("calm");
    saveLook("sky");
    localStorage.clear();
  });

  it("默认素色；换成鲜艳后立即生效并记在本机，不影响外观和明暗；切换到素色就清除", () => {
    saveTheme("dark");
    saveLook("mono");
    expect(document.documentElement.dataset["color"]).toBe("calm");

    savePalette("vivid");
    expect(palette.value).toBe("vivid");
    expect(document.documentElement.dataset["color"]).toBe("vivid");
    expect(document.documentElement.dataset["look"]).toBe("mono");
    expect(current()).toBe("dark");
    expect(localStorage.getItem("color")).toBe("vivid");

    savePalette("calm");
    expect(document.documentElement.dataset["color"]).toBe("calm");
    expect(localStorage.getItem("color")).toBeNull();
  });
});
