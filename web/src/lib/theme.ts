/** 界面明暗：默认跟随系统，手动选过就记在本机。 */

export type ThemeChoice = "auto" | "light" | "dark";

const KEY = "theme";

export function themeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : "auto";
  } catch {
    // 隐私模式下可能读不了本机存储：按跟随系统处理
    return "auto";
  }
}

/** 把明暗写到 `<html data-theme>` 上，配色由 `styles.css` 决定。 */
export function applyTheme(choice: ThemeChoice = themeChoice()): void {
  const dark =
    choice === "dark" ||
    (choice === "auto" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset["theme"] = dark ? "dark" : "light";
}

export function saveTheme(choice: ThemeChoice): void {
  try {
    if (choice === "auto") {
      localStorage.removeItem(KEY);
    } else {
      localStorage.setItem(KEY, choice);
    }
  } catch {
    // 存不下只影响下次打开，这次照样生效
  }
  applyTheme(choice);
}
