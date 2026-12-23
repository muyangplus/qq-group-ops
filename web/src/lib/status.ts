/** 后端状态码 → 中文与颜色：各页面同一套写法；没见过的状态原样显示，不藏掉。 */

export type StatusTone = "ok" | "warning" | "danger" | "muted";

export interface StatusText {
  label: string;
  tone: StatusTone;
}

export type StatusKind =
  | "activity"
  | "appeal"
  | "audit"
  | "delivery"
  | "feedback"
  | "module"
  | "punishment";

const STATUS: Record<StatusKind, Record<string, StatusText>> = {
  activity: {
    draft: { label: "草稿", tone: "muted" },
    open: { label: "报名中", tone: "ok" },
    closed: { label: "已结束", tone: "muted" },
    cancelled: { label: "已取消", tone: "danger" },
  },
  appeal: {
    pending: { label: "待处理", tone: "warning" },
    accepted: { label: "已通过", tone: "ok" },
    rejected: { label: "已驳回", tone: "muted" },
  },
  audit: {
    executed: { label: "已执行", tone: "ok" },
    approved: { label: "已通过", tone: "ok" },
    pending: { label: "待处理", tone: "warning" },
    rejected: { label: "被拒", tone: "danger" },
    expired: { label: "已过期", tone: "muted" },
  },
  delivery: {
    sent: { label: "已发送", tone: "ok" },
    failed: { label: "失败", tone: "danger" },
  },
  feedback: {
    pending: { label: "待处理", tone: "warning" },
    done: { label: "已处理", tone: "ok" },
    dismissed: { label: "不处理", tone: "muted" },
  },
  module: {
    ready: { label: "正常", tone: "ok" },
    pending: { label: "加载中", tone: "muted" },
    degraded: { label: "已降级", tone: "danger" },
  },
  punishment: {
    active: { label: "生效中", tone: "warning" },
    released: { label: "已解除", tone: "muted" },
  },
};

export function statusText(kind: StatusKind, value: string): StatusText {
  return STATUS[kind][value] ?? { label: value, tone: "muted" };
}

/** 处罚、黑名单是怎么来的。 */
const SOURCES: Record<string, string> = {
  keyword: "命中群规则",
  manual: "人工操作",
  card: "在卡片上操作",
};

export function sourceText(value: string): string {
  return SOURCES[value] ?? value;
}
