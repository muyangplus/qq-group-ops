import type { RecognizedAnswer } from "../profile/answerRecognizer.js";

export interface RejectReasonInput {
  answer: string;
  needClass: boolean;
  needName: boolean;
  /** 识别结果；班级库未加载时为空。 */
  detail: RecognizedAnswer | undefined;
  /** 不在允许范围内的项。 */
  violated: ReadonlyArray<"学院" | "年级">;
  patternFailed: boolean;
}

/**
 * 写给申请人的拒绝理由：说清哪里不对、怎么改。
 *
 * 只说申请人自己写的内容。不透露索引里有哪些班级、学院名单和自定义正则——
 * 否则陌生人照着提示就能凑出能通过的回答。
 */
export function applicantRejectReason(input: RejectReasonInput): string {
  const { detail, needClass, needName } = input;
  const required = [
    ...(needClass ? ["班级"] : []),
    ...(needName ? ["姓名"] : []),
  ].join("和");
  if (input.answer.trim().length === 0 && required) {
    return `没有填写回答，请写明${required}后重新申请。`;
  }

  const problems: string[] = [];
  if (needClass && !detail?.className) {
    problems.push(classProblem(detail));
  }
  if (needName && !detail?.name) {
    problems.push("没有识别到姓名");
  }
  if (problems.length > 0) {
    return `${problems.join("，")}。请写明${required}后重新申请。`;
  }
  if (input.violated.length > 0) {
    return `按你填写的班级，${input.violated.join("和")}不在本群允许范围内。`;
  }
  if (input.patternFailed) {
    return "回答不符合入群问题的要求，请看清问题后重新申请。";
  }
  return "回答符合本群设置的拒绝条件。";
}

function classProblem(detail: RecognizedAnswer | undefined): string {
  if (detail?.certainty === "uncertain") {
    return "班级写得不完整或有误，无法确认是哪个班";
  }
  switch (detail?.hint) {
    case "not_found":
      return "没有找到你写的班级";
    case "major_only":
      return "只写了专业或学院，没有写班级";
    default:
      return "没有写班级";
  }
}
