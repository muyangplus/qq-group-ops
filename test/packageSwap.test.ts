import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { swapTargets } from "../src/modules/ops/packageSwap.js";

const failing = vi.hoisted(() => ({ from: "" }));

vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return {
    ...fs,
    renameSync: (from: string, to: string) => {
      if (from === failing.from) {
        throw Object.assign(new Error("EXDEV: cross-device link"), { code: "EXDEV" });
      }
      fs.renameSync(from, to);
    },
  };
});

const TARGETS = ["dist", "web/dist", "scripts"];
let base = "";

afterEach(() => {
  failing.from = "";
  rmSync(base, { recursive: true, force: true });
});

describe("swapTargets 中途失败", () => {
  it.each(TARGETS)("%s 移入失败时全部目录都还原", (target) => {
    base = mkdtempSync(join(tmpdir(), "qqops-swap-"));
    const root = join(base, "root");
    const staged = join(base, "staged");
    for (const [dir, text] of [
      [root, "old"],
      [staged, "new"],
    ] as const) {
      for (const item of TARGETS) {
        mkdirSync(join(dir, item), { recursive: true });
        writeFileSync(join(dir, item, "marker"), text);
      }
    }
    failing.from = join(staged, target);

    expect(() => swapTargets(root, staged)).toThrow("EXDEV");

    for (const item of TARGETS) {
      expect(readFileSync(join(root, item, "marker"), "utf8")).toBe("old");
    }
    expect(readdirSync(root).filter((name) => name.includes(".prev-"))).toEqual([]);
  });
});
