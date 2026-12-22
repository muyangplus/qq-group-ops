import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

import { formatError } from "../../bot/commandKit.js";
import { getLogger } from "../../kernel/logger.js";

const log = getLogger("deploy-installer");

/**
 * 会被整目录（整文件）替换的运行产物。
 *
 * **只动这三项**：`data/`、`.env`、`logs/` 绝不碰（ADR-0065 的能力边界）；
 * 依赖清单与 `.env.example` 只作为参考随包刷新，不是「替换面」。
 */
export const DEPLOY_TARGETS: readonly string[] = ["dist", "web/dist", "scripts"];

/** 随包刷新、但不在替换面里的参考文件（存在才动，不新增也不删除）。 */
export const DEPLOY_REFERENCE_FILES: readonly string[] = [
  "pnpm-lock.yaml",
  ".env.example",
];

/**
 * **整目录原子替换**：`dist` / `web/dist` / `scripts`。
 *
 * 逐个 target 做「旧 → `.prev`、新 → 正位」；**任何一个失败就整体回退**（把已经换掉的
 * 目录从 `.prev` 换回来），绝不留下半套（真机事故 2 的教训：混装 dist）。
 * 全部成功后再删 `.prev`（它只是替换期的保险）。
 *
 * `data/`、`.env`、`logs/` 与其它一切都不在替换面里 —— 只承认 `DEPLOY_TARGETS` 这三项。
 */
export function swapTargets(root: string, unpackDir: string, targets = DEPLOY_TARGETS): void {
  const backupSuffix = `.prev-${process.pid}`;
  // ⚠️ 缺目标**必须报错**，绝不静默跳过：`dist/` 是代码本体，缺了就等于「什么都没换」；
  // `web/dist` / `scripts` 缺了会留下半套产物。ADR-0073：0.30.0 那次「报成功但现役产物没动」
  // 能瞒过三道自检，这里原来的 `continue` 是最后一环 —— 换成抛错之后，这种包根本进不去。
  const missing = targets.filter((target) => !existsSync(join(unpackDir, target)));
  if (missing.length > 0) {
    throw new Error(
      `产物包缺少 ${missing.join(" / ")}（包必须包含 ${targets.join(" / ")}）`,
    );
  }
  const done: Array<{ target: string; hadPrev: boolean }> = [];
  try {
    for (const target of targets) {
      const live = join(root, target);
      const staged = join(unpackDir, target);
      mkdirSync(dirname(live), { recursive: true });
      const backup = `${live}${backupSuffix}`;
      rmSync(backup, { recursive: true, force: true });
      const hadPrev = existsSync(live);
      if (hadPrev) {
        renameSync(live, backup);
      }
      // 先登记再移入：移入失败（例如 `data/` 单独挂载 → `EXDEV`）时，这一项的旧目录也要换回来
      done.push({ target, hadPrev });
      renameSync(staged, live);
    }
    // 参考文件（依赖清单 / `.env.example`）：存在才刷新，不动替换面
    for (const extra of DEPLOY_REFERENCE_FILES) {
      const staged = join(unpackDir, extra);
      if (existsSync(staged)) {
        copyFileSync(staged, join(root, extra));
      }
    }
  } catch (error) {
    for (const item of [...done].reverse()) {
      const live = join(root, item.target);
      const backup = `${live}${backupSuffix}`;
      try {
        rmSync(live, { recursive: true, force: true });
        if (item.hadPrev) {
          renameSync(backup, live);
        }
      } catch (rollbackError) {
        log.error("swap rollback failed", {
          target: item.target,
          error: formatError(rollbackError),
        });
      }
    }
    throw error;
  }
  for (const item of done) {
    rmSync(`${join(root, item.target)}${backupSuffix}`, { recursive: true, force: true });
  }
}
