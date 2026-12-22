/** 个人资料 / 别名指令的用法文案。 */

import type { UserProfileField } from "./userProfiles.js";

/** `/profile set` 的字段别名。 */
export const PROFILE_FIELD_ALIASES = new Map<string, UserProfileField>(Object.entries({
  name: "name",
  姓名: "name",
  名字: "name",
  id: "studentId",
  studentid: "studentId",
  学号: "studentId",
  class: "className",
  classname: "className",
  班级: "className",
  college: "college",
  学院: "college",
  year: "year",
  年级: "year",
} as const));

/** 回执里显示的中文字段名。 */
export const PROFILE_FIELD_LABELS: Record<UserProfileField, string> = {
  name: "姓名",
  studentId: "学号",
  className: "班级",
  college: "学院",
  year: "年级",
};

export const ALIAS_USAGE = [
  "用法（仅全局超级管理员）：",
  "  /alias                            查看别名表",
  "  /alias set <别名> <规范名>         新增/覆盖（目标必须是班级库里的班级/学院/专业）",
  "  /alias del <别名>                 删除",
  "",
  "示例：",
  "  /alias set 环工2214 环境类2214",
  "  /alias set 化生学院 化学与生命科学学院",
  "说明：目标类型由规范名自动判定；别名会用于 /profile set 智能识别与入群审核的班级匹配。",
].join("\n");

export const PROFILE_USAGE = [
  "用法：",
  "  /profile                                 查看个人资料",
  "  /profile set <班级> <姓名> <11位学号>      智能识别，顺序随意、分隔符随意",
  "  /profile set name <姓名>                  姓名",
  "  /profile set id <11位学号>                学号（前两位决定年级：22-26）",
  "  /profile set class <班级>                 班级（必须在班级库里，自动带出学院）",
  "  /profile set college <学院>               学院（可手动覆盖）",
  "  /profile set year <年级>                  年级（可手动覆盖，只写两位，如 22）",
  "  /profile set <字段> clear                 清除单个字段",
  "  /profile clear                            清空整份资料",
  "",
  "智能识别支持：空格 / - / + / 分隔，如 材化2211 张三 22123456789",
  "或 张三-材化2211-22123456789；也可用 班级=材化2211 明确指定。",
  "年级只接受两位（22），四位年份（2022）会被拒绝。",
  "识别不确定时不会写入，会列出识别结果并提示改用 字段=值。",
].join("\n");
