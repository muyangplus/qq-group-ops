import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { service } from "./helpers/commandHarness.js";

/**
 * 架构守卫：分层与模块依赖方向（ADR-0075、docs/ARCHITECTURE.md）。
 *
 * 红了不要改这里的顺序去迁就代码：先看能不能在使用方声明一个最小接口（端口），
 * 由 `app/` 注入实现。
 */

const SRC = fileURLToPath(new URL("../src", import.meta.url));

/** 分层，自下而上：只能引用同层或更低层。 */
const LAYERS = [
  "kernel",
  "infra",
  "bot",
  "modules",
  "adminApi",
  "app",
  "entry",
];

/** 功能模块，自下而上：只能引用排在自己前面的模块（所以不可能成环）。 */
const MODULE_ORDER = [
  "permissions",
  "identity",
  "profile",
  "audit",
  "settings",
  "rules",
  "blacklist",
  "join",
  "notifications",
  "sanctions",
  "moderation",
  "activity",
  "announcements",
  "digest",
  "polls",
  "forms",
  "feedback",
  "privacy",
  "lookup",
  "faq",
  "guide",
  "ops",
];

/** 独立进程入口：自己装配依赖，按入口层对待。 */
const ENTRIES = new Set(["adminApi/main.ts", "adminApi/cliToken.ts"]);

interface Import {
  from: string;
  to: string;
}

const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((file) => file.split("\\").join("/"))
  .filter((file) => file.endsWith(".ts"));

const imports: Import[] = files.flatMap((from) => {
  const text = readFileSync(join(SRC, from), "utf8");
  const specifiers = text.matchAll(
    /(?:\bfrom\s+|\bimport\s*\(\s*|^import\s+)"(\.[^"]+)"/gmu,
  );
  return [...specifiers].map((match) => ({
    from,
    to: relative(SRC, join(SRC, dirname(from), match[1]!))
      .split("\\")
      .join("/")
      .replace(/\.js$/u, ".ts"),
  }));
});

function layerOf(file: string): number {
  const top = file.includes("/") ? file.split("/")[0]! : "entry";
  return LAYERS.indexOf(ENTRIES.has(file) ? "entry" : top);
}

function moduleOf(file: string): string | undefined {
  return /^modules\/([^/]+)\//u.exec(file)?.[1];
}

const describeImport = ({ from, to }: Import): string => `${from} → ${to}`;

describe("架构守卫", () => {
  it("每个源文件都属于已知的分层与模块", () => {
    expect(imports.length).toBeGreaterThan(100);
    expect(files.filter((file) => layerOf(file) < 0)).toEqual([]);
    const modules = new Set(
      files.map(moduleOf).filter((name) => name !== undefined),
    );
    expect([...modules].sort()).toEqual([...MODULE_ORDER].sort());
  });

  it("下层不引用上层", () => {
    const offenders = imports.filter(
      ({ from, to }) => layerOf(from) < layerOf(to),
    );
    expect(offenders.map(describeImport)).toEqual([]);
  });

  it("模块只引用排在自己前面的模块", () => {
    const offenders = imports.filter(({ from, to }) => {
      const [source, target] = [moduleOf(from), moduleOf(to)];
      return (
        source !== undefined &&
        target !== undefined &&
        MODULE_ORDER.indexOf(source) < MODULE_ORDER.indexOf(target)
      );
    });
    expect(offenders.map(describeImport)).toEqual([]);
  });

  it("模块的指令 / 回调 / 上下文不被别的模块引用", () => {
    const offenders = imports.filter(({ from, to }) => {
      const target = moduleOf(to);
      return (
        moduleOf(from) !== undefined &&
        target !== undefined &&
        target !== moduleOf(from) &&
        /(?:Commands|\/callbacks|\/context|\/index)\.ts$/u.test(to)
      );
    });
    expect(offenders.map(describeImport)).toEqual([]);
  });

  it("指令名与回调命名空间全局唯一", () => {
    const commands = service.modules.flatMap((module) =>
      (module.commands ?? []).flatMap((command) => command.names),
    );
    const callbacks = service.modules.flatMap((module) =>
      (module.callbacks ?? []).map((callback) => callback.namespace),
    );
    expect(new Set(commands).size).toBe(commands.length);
    expect(new Set(callbacks).size).toBe(callbacks.length);
    expect(commands.length).toBeGreaterThan(40);
  });
});
