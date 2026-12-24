import type { FastifyInstance } from "fastify";

import { formatError } from "../../kernel/errors.js";
import type { Logger } from "../../kernel/logger.js";
import { AdminApiRequestError } from "../errors.js";
import { errorBody } from "./request.js";

/** 404 与异常 → `{ error, message }` 响应体。 */
export function registerFailureHandlers(app: FastifyInstance, log: Logger): void {
  app.setNotFoundHandler(async (_request, reply) =>
    reply.code(404).send(
      errorBody(
        "not_found",
        "管理 API 没有这个接口。管理后台页面（`/`、`/login` 等）默认由本服务托管 web/dist；" +
          "如果这里是 404，多半是没部署前端或 ADMIN_API_WEB_DIR 留空了 ——" +
          "把整个域名反代到这个端口是对的做法，页面由本服务提供。",
      ),
    ),
  );

  app.setErrorHandler(async (error, _request, reply) => {
    // 主动给出的判定（权限不足 / 参数非法 / 不存在 / 已被处理 / 未装配）：按原状态码回
    if (error instanceof AdminApiRequestError) {
      log.info("admin api request rejected", {
        status: error.statusCode,
        error: error.errorCode,
      });
      return reply
        .code(error.statusCode)
        .send(errorBody(error.errorCode, error.message));
    }
    // Fastify 自带的 4xx（body 解析失败 / 不支持的 Content-Type / 空 body 等）也是**调用方的问题**，
    // 必须按原状态码回：以前一律吞成 500，客户端会以为服务挂了（真机 e2e 就踩到过）。
    const status = (error as { statusCode?: unknown }).statusCode;
    const message = formatError(error);
    if (typeof status === "number" && status >= 400 && status < 500) {
      log.info("admin api bad request", { status, error: message });
      return reply.code(status).send(errorBody("bad_request", message));
    }
    log.warn("admin api error", {
      error: message,
      // 500 一律带调用栈：这条日志就是排查入口（曾经只有一句 message，定位花了不少时间）
      stack: error instanceof Error ? error.stack : undefined,
    });
    return reply.code(500).send(errorBody("internal_error", "服务内部错误。"));
  });
}
