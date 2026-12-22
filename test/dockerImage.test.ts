import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** 运行镜像只有显式 COPY 进去的文件：运行时按路径读的非编译产物要逐个列出。 */
describe("Docker 运行镜像", () => {
  it("带上自我重启助手，否则容器里 /restart 必失败", () => {
    const dockerfile = readFileSync(`${ROOT}/Dockerfile`, "utf8");
    const runtimeStage = dockerfile.slice(dockerfile.lastIndexOf("\nFROM "));

    expect(existsSync(`${ROOT}/scripts/respawn.mjs`)).toBe(true);
    expect(runtimeStage).toMatch(
      /^COPY scripts\/respawn\.mjs \.\/scripts\/respawn\.mjs$/mu,
    );
  });
});
