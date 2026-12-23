/** 展示层的格式化函数：各页面共用同一套写法，不各写一份。 */

/** 正文字段缺省时的兜底：空串给「—」，别让单元格看起来像坏了。 */
export function orDash(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : "—";
}

/**
 * 本地时间 `YYYY-MM-DD HH:MM:SS`。
 *
 * 入参可能是 ISO 字符串，也可能是毫秒数（或数字字符串）；缺省给「—」，
 * 解析不出来时原样显示（不出 `Invalid Date`）。
 */
export function formatDateTime(value: string | number | undefined): string {
  if (value === undefined) {
    return "—";
  }
  const date = new Date(
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value,
  );
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  const pad = (part: number): string => String(part).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    ` ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/** 多久之前：`刚刚` / `5 分钟前` / `3 小时前` / `2 天前`；超过 30 天给日期。 */
export function formatAgo(value: string, now = Date.now()): string {
  const at = new Date(value).getTime();
  if (Number.isNaN(at)) {
    return value;
  }
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) {
    return "刚刚";
  }
  if (minutes < 60) {
    return `${minutes} 分钟前`;
  }
  if (minutes < 1440) {
    return `${Math.floor(minutes / 60)} 小时前`;
  }
  const days = Math.floor(minutes / 1440);
  return days <= 30 ? `${days} 天前` : formatDateTime(value).slice(0, 10);
}

/** 哪一天：`今天` / `昨天` / `明天` / `12 月 20 日`；不是今年的带上年份。 */
export function formatDay(value: string, now = Date.now()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const today = new Date(now);
  const midnight = (day: Date): number => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
  const days = (midnight(today) - midnight(date)) / 86_400_000;
  if (days === 0 || days === 1) {
    return days === 0 ? "今天" : "昨天";
  }
  if (days === -1) {
    return "明天";
  }
  const text = `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  return date.getFullYear() === today.getFullYear() ? text : `${date.getFullYear()} 年 ${text}`;
}

/** 几点几分：`09:05`；和 `formatDay` 的分组标题配着用。 */
export function formatClock(value: string): string {
  return formatDateTime(value).slice(11, 16) || value;
}

/** 正文里的时间：`今天 15:30`、`12 月 24 日 15:30`。精确到秒的只放在详情和悬停提示里。 */
export function formatWhen(value: string | undefined): string {
  if (value === undefined || Number.isNaN(new Date(value).getTime())) {
    return formatDateTime(value);
  }
  return `${formatDay(value)} ${formatClock(value)}`;
}

/** 毫秒 → `1 天 2 小时 3 分钟`（为 0 的天 / 小时不出，分钟总是出）。 */
export function formatUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [
    days > 0 ? `${days} 天` : "",
    hours > 0 ? `${hours} 小时` : "",
    `${minutes} 分钟`,
  ]
    .filter((part) => part.length > 0)
    .join(" ");
}

/** 字节数 → `128.0 MB` / `1.25 GB`（与机器人 `/status proc` 同一套写法）。 */
export function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

/**
 * 任务节拍：`0` = 每轮都跑（跟统一扫描周期同频），否则换算成秒 / 分 / 小时。
 * 全项目只有一个定时器，每个任务只是「到点才真的执行」。
 */
export function formatCadence(minIntervalMs: number, scanIntervalMs: number): string {
  if (minIntervalMs <= 0) {
    return `每轮（${Math.round(scanIntervalMs / 1000)} 秒）`;
  }
  if (minIntervalMs % 3_600_000 === 0) {
    return `${minIntervalMs / 3_600_000} 小时`;
  }
  if (minIntervalMs % 60_000 === 0) {
    return `${minIntervalMs / 60_000} 分钟`;
  }
  return `${Math.round(minIntervalMs / 1000)} 秒`;
}
