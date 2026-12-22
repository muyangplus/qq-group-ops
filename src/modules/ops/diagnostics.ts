import type { MigrationResult } from "../../infra/db/migrate.js";
import type { WriteQueue } from "../../infra/db/writeQueue.js";
import type { Settings } from "../../kernel/config.js";

/** 进程级诊断依赖（`/status proc`）。 */
export interface DiagnosticsDeps {
  settings: Settings;
  writeQueue: WriteQueue;
  /** 启动期迁移里的非致命问题（补列 / 数据归一化失败），由 `/status proc` 展示。 */
  migration?: MigrationResult | undefined;
}
