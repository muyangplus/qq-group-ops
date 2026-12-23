import { describeJoinListCheck, type JoinListCheck } from "./joinListMatch.js";

/** 入群审核意见的文案（`/pending` 列表、推送卡片与自动拒绝理由共用）。 */

export interface JoinOpinionInput {
  className?: string | undefined;
  name?: string | undefined;
  major?: string | undefined;
  college?: string | undefined;
  year?: string | undefined;
  missing: readonly string[];
  configIssue?: string | undefined;
  action: "approve" | "reject" | "manual";
  /** 是否配置了任何规则要求。 */
  hasRequirements: boolean;
  /** 班级是按简称推断的：申请人的原写法。 */
  inferredFrom?: string | undefined;
  listCheck?: JoinListCheck | undefined;
}

const SUGGESTIONS: Record<JoinOpinionInput["action"], string> = {
  approve: "通过",
  reject: "拒绝",
  manual: "人工核实",
};

/** 意见里保留的原始回答长度。 */
const MAX_ANSWER_LENGTH = 200;

export function renderJoinOpinion(
  answer: string,
  input: JoinOpinionInput,
): string {
  return [
    "审核意见（按当前入群规则自动生成）：",
    `  识别到：${recognizedText(input) || "（无）"}`,
    `  ${requirementText(input)}`,
    ...(input.listCheck
      ? [`  名单：${describeJoinListCheck(input.listCheck)}`]
      : []),
    `  建议：${SUGGESTIONS[input.action]}`,
    `  原始回答：${truncate(answer, MAX_ANSWER_LENGTH)}`,
  ].join("\n");
}

function recognizedText(input: JoinOpinionInput): string {
  const hits: string[] = [];
  if (input.className) {
    const detail = [
      input.major,
      input.college,
      input.year ? `${input.year} 级` : undefined,
    ]
      .filter(Boolean)
      .join(" / ");
    const inferred = input.inferredFrom
      ? `，按「${input.inferredFrom}」推断`
      : "";
    hits.push(
      `班级 ${input.className}${detail ? `（${detail}）` : ""}${inferred}`,
    );
  }
  if (input.name) {
    hits.push(`姓名 ${input.name}`);
  }
  return hits.join("、");
}

function requirementText(input: JoinOpinionInput): string {
  if (input.configIssue) {
    return `配置问题：${input.configIssue}`;
  }
  if (input.missing.length > 0) {
    return `缺少：${input.missing.join("、")}`;
  }
  return input.hasRequirements ? "规则要求已全部满足" : "未配置规则要求";
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}
