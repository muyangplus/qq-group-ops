import { ref } from "vue";

/**
 * 界面的三项个人设置，都只记在本机：
 * - 外观：`sky` = 浅蓝卡片（默认），`mono` = 黑白双栏；
 * - 配色：`calm` = 素色（默认），`vivid` = 鲜艳；
 * - 明暗：默认跟随系统。
 *
 * 结果写在 `<html data-look data-color data-theme>` 上，配色由 `styles.css` 决定；
 * 两种外观布局不同的页面（工作台、入群审批、申诉）读 `look`。
 */

export type ThemeChoice = "auto" | "light" | "dark";
export type Look = "sky" | "mono";
export type Palette = "calm" | "vivid";

const THEME_KEY = "theme";
const LOOK_KEY = "look";
const PALETTE_KEY = "color";

/** 隐私模式下可能读写不了本机存储：读不到按默认，存不下只影响下次打开。 */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // 见 read
  }
}

export function themeChoice(): ThemeChoice {
  const saved = read(THEME_KEY);
  return saved === "light" || saved === "dark" ? saved : "auto";
}

function savedLook(): Look {
  return read(LOOK_KEY) === "mono" ? "mono" : "sky";
}

/** 当前外观；改它用 `saveLook`。 */
export const look = ref<Look>(savedLook());

/** 当前配色；改它用 `savePalette`。 */
export const palette = ref<Palette>(read(PALETTE_KEY) === "vivid" ? "vivid" : "calm");

/** 手机浏览器顶栏的颜色，跟页面底色一致。 */
const BAR_COLORS: Record<Look, Record<Palette, Record<"light" | "dark", string>>> = {
  sky: {
    calm: { light: "#f4f5f8", dark: "#14171d" },
    vivid: { light: "#dcedff", dark: "#0d1526" },
  },
  mono: {
    calm: { light: "#ffffff", dark: "#0e0f11" },
    vivid: { light: "#ffffff", dark: "#0e0f11" },
  },
};

let switches = 0;

/**
 * 换样子的那一下关掉所有过渡，等新样子画出来再恢复。
 * 每个元素都带颜色过渡，整页一起渐变时每一帧都要重算全部样式，会明显卡顿。
 */
function withoutTransitions(root: HTMLElement): void {
  const current = ++switches;
  root.classList.add("switching");
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      // 连着点几下时，由最后一次来恢复
      if (current === switches) {
        root.classList.remove("switching");
      }
    }),
  );
}

export function applyTheme(choice: ThemeChoice = themeChoice()): void {
  const dark =
    choice === "dark" ||
    (choice === "auto" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const theme = dark ? "dark" : "light";
  const root = document.documentElement;
  withoutTransitions(root);
  root.dataset["theme"] = theme;
  root.dataset["look"] = look.value;
  root.dataset["color"] = palette.value;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", BAR_COLORS[look.value][palette.value][theme]);
}

export function saveTheme(choice: ThemeChoice): void {
  write(THEME_KEY, choice === "auto" ? null : choice);
  applyTheme(choice);
}

export function saveLook(choice: Look): void {
  write(LOOK_KEY, choice === "sky" ? null : choice);
  look.value = choice;
  applyTheme();
}

export function savePalette(choice: Palette): void {
  write(PALETTE_KEY, choice === "calm" ? null : choice);
  palette.value = choice;
  applyTheme();
}
