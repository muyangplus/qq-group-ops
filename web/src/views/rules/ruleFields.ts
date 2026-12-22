/** 规则字段名与取值的展示 / 解析（纯函数）。 */

/** 常用字段名（只是输入提示：真正合法的字段由机器人侧解析，写错会回 400）。 */
export const FIELD_HINTS = [
  "keywords",
  "warning",
  "mute",
  "autoApprove",
  "joinAudit",
  "wordFilter",
  "export",
  "punishActions",
  "joinDecision",
  "joinRequireClass",
  "joinRequireName",
  "joinAnswerPattern",
  "joinReviewOpinion",
  "notifyAutoApproved",
  "allowColleges",
  "denyColleges",
  "allowYears",
  "denyYears",
];

/** 字段值的展示文本：没配过说「（未设置）」，空值说「（空）」，开关说开 / 关，列表用顿号连。 */
export function displayRuleValue(value: unknown): string {
  if (value === undefined) {
    return "（未设置）";
  }
  if (typeof value === "boolean") {
    return value ? "开" : "关";
  }
  const text = Array.isArray(value)
    ? value.join("、")
    : typeof value === "object" && value !== null
      ? JSON.stringify(value)
      : String(value);
  return text === "" ? "（空）" : text;
}

/** 字段值放进输入框的写法：列表用半角逗号连（机器人侧解析器认的分隔符）。 */
export function editableRuleValue(value: unknown): string {
  if (value === undefined) {
    return "";
  }
  return Array.isArray(value) ? value.join(",") : String(value);
}

/**
 * 一次粘贴多个词：**逗号 / 顿号 / 空格**（含全角与换行）都当分隔符，拆成数组交给后端。
 *
 * 为什么在前端拆：后端的 `words` 就是「批量逐条」的语义，一次请求比循环单发少很多往返；
 * 逐条的校验（空 / 超长 / 已存在 / 不存在）仍然由后端做，错的只进 `skipped`。
 */
export function splitWords(text: string): string[] {
  return text
    .split(/[,，、;；\s]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

/** 把后端的 `skipped` 展开成人话：`词（原因）` 逐个列出，不静默吞掉。 */
export function skipText(skipped: Array<{ word: string; reason: string }>): string {
  return skipped.map((item) => `${item.word === "" ? "（空）" : item.word}（${item.reason}）`).join("；");
}
