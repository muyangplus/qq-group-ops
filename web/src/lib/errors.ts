import { ApiError } from "@/api/client";

/** 任意异常 → 给人看的一句话：`ApiError` 的 message 就是服务端给的中文原因，其余原样转文本。 */
export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : String(error);
}
