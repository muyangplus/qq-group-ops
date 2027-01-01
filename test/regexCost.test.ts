import { describe, expect, it } from "vitest";

import { isRunawayRegex } from "../src/modules/rules/regexCost.js";
import { requireValidRegex } from "../src/modules/rules/ruleParsing.js";

describe("isRunawayRegex", () => {
  it.each([
    "(a+)+$",
    "(\\d+)*x",
    "(加微|加微信?)+$",
    "([\\p{Script=Han}]+)*。",
  ])("认出会卡死的写法：%s", (pattern) => {
    expect(isRunawayRegex(pattern)).toBe(true);
  });

  it.each([
    "加.{0,5}微",
    ".*加.*微.*",
    "^\\d{4}级.+班$",
    "(?:兼职|刷单).{0,10}(?:日结|佣金)",
    "[\\p{Script=Han}]{2,4}\\s*\\d{8,12}",
  ])("常见写法照常放行：%s", (pattern) => {
    expect(isRunawayRegex(pattern)).toBe(false);
  });

  it("保存规则时拒绝，提示里不带正则原文", () => {
    expect(() => requireValidRegex("(a+)+$", "内容审核正则")).toThrow(
      /^内容审核正则执行过慢/u,
    );
  });
});
