import type { FastifyReply, FastifyRequest } from "fastify";

import { EXPIRY_DAYS_ERROR, isExpiryDays } from "../../kernel/expiry.js";
import type {
  AdminApiCsvExport,
  AdminApiRange,
  AdminApiSlice,
} from "../contract/index.js";
import { badRequest } from "../errors.js";

/** 请求 / 响应的公共小工具：路由只关心业务参数，不重复写类型判断。 */

export type AdminApiBody = Record<string, unknown>;

export function errorBody(
  code: string,
  message: string,
): { error: string; message: string } {
  return { error: code, message };
}

/** 请求体；没带时按空对象处理。 */
export function bodyOf(request: FastifyRequest): AdminApiBody {
  return (request.body ?? {}) as AdminApiBody;
}

export function queryOf(request: FastifyRequest): Record<string, unknown> {
  return request.query as Record<string, unknown>;
}

/** 路径参数（路由模板保证它们存在）。 */
export function paramsOf<K extends string>(
  request: FastifyRequest,
): Record<K, string> {
  return request.params as Record<K, string>;
}

/** 去空白后的字符串；不是字符串或为空时返回 `undefined`。 */
export function textOf(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** 原样的字符串（不去空白、允许空串）；不是字符串时返回 `undefined`。 */
export function stringOf(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** 必填文本：缺失或为空时回 400。 */
export function requireText(value: unknown, message: string): string {
  const text = textOf(value);
  if (text === undefined) {
    throw badRequest(message);
  }
  return text;
}

/** 必须是字符串（允许空串，用来表示「清空」）。 */
export function requireString(value: unknown, message: string): string {
  if (typeof value !== "string") {
    throw badRequest(message);
  }
  return value;
}

/** 可选的到期天数（黑名单 / 权限）：不传或 `null` = 永久，写错回 400（不能悄悄变成永久）。 */
export function optionalDays(value: unknown): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isExpiryDays(value)) {
    throw badRequest(`days 不对：${EXPIRY_DAYS_ERROR}`);
  }
  return value;
}

/** 数组里的字符串项（其余类型丢弃）；不是数组时返回空数组。 */
export function stringItems(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function positiveQueryInt(value: unknown, fallback: number): number {
  const parsed =
    typeof value === "string" ? Number.parseInt(value, 10) : Number.NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export interface AdminApiPage<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

/** `?page=&pageSize=`（默认每页 50，最多 200）。 */
function pageOf(query: Record<string, unknown>): { page: number; pageSize: number } {
  return {
    page: positiveQueryInt(query.page, 1),
    pageSize: Math.min(positiveQueryInt(query.pageSize, 50), 200),
  };
}

/** 按 `?page=&pageSize=` 切页。 */
export function paginate<T>(
  items: readonly T[],
  query: Record<string, unknown>,
): AdminApiPage<T> {
  const { page, pageSize } = pageOf(query);
  const start = (page - 1) * pageSize;
  return {
    total: items.length,
    page,
    pageSize,
    items: items.slice(start, start + pageSize),
  };
}

/** 数据源自己会切页时用它：只取当前页那一段，不必先把整张列表换算成 API 形状。 */
export async function paginateFrom<S extends AdminApiSlice<unknown>>(
  read: (range: AdminApiRange) => Promise<S>,
  query: Record<string, unknown>,
): Promise<S & { page: number; pageSize: number }> {
  const { page, pageSize } = pageOf(query);
  const slice = await read({ offset: (page - 1) * pageSize, limit: pageSize });
  return { ...slice, page, pageSize };
}

/** CSV 下载。带 BOM：没有它 Excel 会按本地编码猜，中文列名直接乱码。 */
export function sendCsv(reply: FastifyReply, file: AdminApiCsvExport): FastifyReply {
  reply.header("content-type", "text/csv; charset=utf-8");
  reply.header("content-disposition", `attachment; filename="${file.filename}"`);
  return reply.send(`\uFEFF${file.csv}`);
}
