import type { UserProfile } from "../profile/userProfiles.js";
import {
  ActivityRuleError,
  type Activity,
  type ActivityEligibility,
} from "./activityCore.js";

/** 学号前两位 → 年级（`22`）；无效时抛业务错误。 */
export function studentYear(studentId: string): string {
  const trimmed = studentId.trim();
  if (!/^\d{11}$/u.test(trimmed)) {
    throw new ActivityRuleError("个人资料里的学号不是 11 位，请用 /profile set id 重新填写");
  }
  return trimmed.slice(0, 2);
}

/** 学院匹配：完全相等或互为子串（允许「环境」匹配「环境科学与工程学院」）。 */
function matchesCollege(list: readonly string[], college: string): boolean {
  return list.some(
    (value) =>
      value === college || college.includes(value) || value.includes(college),
  );
}

/**
 * 报名资格校验：黑名单优先，然后白名单（空 = 不限）；不符合时抛 `ActivityRuleError`。
 *
 * 年级取学号前两位（22-26），学院来自个人资料（可由班级库自动带出）。
 */
export function checkEligibility(
  activity: Activity,
  profile: UserProfile,
): ActivityEligibility {
  const { studentId, className, college } = profile;
  const year = studentYear(studentId);
  const { allowColleges, denyColleges, allowYears, denyYears } = activity;

  if (denyYears.includes(year)) {
    throw new ActivityRuleError(`本活动不接受 ${year} 级报名`);
  }
  if (college.length > 0 && matchesCollege(denyColleges, college)) {
    throw new ActivityRuleError(`本活动不接受「${college}」的同学报名`);
  }
  if (allowYears.length > 0 && !allowYears.includes(year)) {
    throw new ActivityRuleError(
      `本活动仅限 ${allowYears.join(" / ")} 级报名（你的年级：${year}）`,
    );
  }
  if (allowColleges.length > 0) {
    if (college.length === 0) {
      throw new ActivityRuleError(
        "本活动限学院报名，请先用 /profile set college <学院> 补全学院",
      );
    }
    if (!matchesCollege(allowColleges, college)) {
      throw new ActivityRuleError(
        `本活动仅限 ${allowColleges.join(" / ")} 报名（你的学院：${college}）`,
      );
    }
  }
  return { studentId, className, college, year };
}
