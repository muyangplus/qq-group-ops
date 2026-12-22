/** 附加问题编辑框的一行；`options` 用 `/` 分开，空 = 填空题。 */
export interface QuestionDraft {
  label: string;
  options: string;
  optional: boolean;
}

export const MAX_QUESTIONS = 5;

/** 后端写法 `组别=A组/B组；备注（选填）` → 编辑行。 */
export function toDrafts(text: string): QuestionDraft[] {
  return text
    .split("；")
    .filter((part) => part.length > 0)
    .map((part) => {
      const optional = part.endsWith("（选填）");
      const [label = "", ...options] = part.replace(/（选填）$/u, "").split("=");
      return { label, options: options.join("="), optional };
    });
}

/** 编辑行 → 后端写法；没写题目的行忽略，一道都没有时是 `clear`（不再问）。 */
export function toText(drafts: readonly QuestionDraft[]): string {
  const parts = drafts
    .filter((draft) => draft.label.trim().length > 0)
    .map(({ label, options, optional }) => {
      const choices = options.trim().replace(/[、,，]/gu, "/");
      return `${label.trim()}${choices ? `=${choices}` : ""}${optional ? "（选填）" : ""}`;
    });
  return parts.length > 0 ? parts.join("；") : "clear";
}
