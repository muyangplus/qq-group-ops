import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEPLOY_TARGETS, swapTargets } from "../src/modules/ops/packageSwap.js";

/** 让「改名源路径」命中时抛 EXDEV（等价于 `data/` 单独挂载：跨文件系统不能 rename）。 */
const failing = vi.hoisted(() => ({ source: "" }));

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    renameSync: (from: string, to: string): void => {
      if (from === failing.source) {
        throw new Error("EXDEV: cross-device link not permitted");
      }
      fs.renameSync(from, to);
    },
  };
});

let base: string;
let root: string;
let unpackDir: string;

function writeTargets(dir: string, content: string): void {
  for (const target of DEPLOY_TARGETS) {
    mkdirSync(join(dir, target), { recursive: true });
    writeFileSync(join(dir, target, "file.txt"), content);
  }
}

function expectLive(content: string): void {
  for (const target of DEPLOY_TARGETS) {
    expect(readFileSync(join(root, target, "file.txt"), "utf8")).toBe(content);
  }
  const names = readdirSync(root, { recursive: true, encoding: "utf8" });
  expect(names.filter((name) => name.includes(".prev-"))).toEqual([]);
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "swap-"));
  root = join(base, "app");
  unpackDir = join(base, "unpack");
  writeTargets(root, "old");
  writeTargets(unpackDir, "new");
});

afterEach(() => {
  failing.source = "";
  rmSync(base, { recursive: true, force: true });
});

describe("swapTargets", () => {
  it("全部成功：换成新产物，不留 .prev", () => {
    swapTargets(root, unpackDir);
    expectLive("new");
  });

  it.each([...DEPLOY_TARGETS])("新的 %s 移不到正位：连同它自己一起切换到旧产物", (target) => {
    failing.source = join(unpackDir, target);
    expect(() => swapTargets(root, unpackDir)).toThrow("EXDEV");
    expectLive("old");
  });

  it.each([...DEPLOY_TARGETS])("旧的 %s 挪不开：现役产物原样保留", (target) => {
    failing.source = join(root, target);
    expect(() => swapTargets(root, unpackDir)).toThrow("EXDEV");
    expectLive("old");
  });

  it("原来没有的目录移不到正位：回退后仍然没有", () => {
    rmSync(join(root, "scripts"), { recursive: true });
    failing.source = join(unpackDir, "scripts");
    expect(() => swapTargets(root, unpackDir)).toThrow("EXDEV");
    expect(existsSync(join(root, "scripts"))).toBe(false);
    expect(readFileSync(join(root, "dist", "file.txt"), "utf8")).toBe("old");
  });
});
