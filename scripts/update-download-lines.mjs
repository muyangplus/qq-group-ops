/**
 * 把内置的下载线路清单换成官网上最新的（发版前跑，见 docs/CD.md）。
 *
 *   pnpm lines:update
 *
 * 取不到、读不懂或没有更新时保留仓库里的，退出码仍是 0，不拦发版。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { readLineList } from "../src/infra/download/lines.ts";

const LINE_LIST_URL = "https://www.muyangplus.top/dl/lines.json";
const FILE = fileURLToPath(
  new URL("../src/infra/download/lines.json", import.meta.url),
);

const { version: mine } = readLineList(readFileSync(FILE, "utf8"));
try {
  const response = await fetch(LINE_LIST_URL, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const text = await response.text();
  const { version } = readLineList(text);
  if (version > mine) {
    writeFileSync(FILE, text);
    console.log(`线路清单换成第 ${version} 版了，跟着这次发版提交。`);
  } else {
    console.log(`内置的第 ${mine} 版已经是新的。`);
  }
} catch (error) {
  console.warn(`没取到线路清单，先用内置的第 ${mine} 版：${error.message}`);
}
