import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LineListStore } from "../src/infra/download/lineList.js";
import type { InstallNotice } from "../src/modules/ops/deployTypes.js";
import { RELEASE_REPO, ReleasePuller } from "../src/modules/ops/releasePuller.js";

const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

/** 自己从 GitHub Release 下载安装包（ADR-0114）。 */
describe("ReleasePuller", () => {
  let dir: string;
  let incoming: string;
  let running: string;
  let pending: string | undefined;
  let mirror: string;
  let body: Uint8Array;
  let release: Record<string, unknown>;
  let served: (url: string) => Uint8Array | undefined;
  let requested: string[];
  let notices: InstallNotice[];

  const publish = (version: string, data: Uint8Array, asset: Record<string, unknown> = {}): void => {
    body = data;
    const name = `deploy-${version}.tgz`;
    release = {
      tag_name: `v${version}`,
      assets: [
        {
          name,
          state: "uploaded",
          size: data.byteLength,
          digest: `sha256:${sha256(data)}`,
          browser_download_url: `https://github.com/${RELEASE_REPO}/releases/download/v${version}/${name}`,
          ...asset,
        },
      ],
    };
  };

  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    requested.push(url);
    if (url.startsWith("https://api.github.com/")) {
      return Response.json(release);
    }
    const data = served(url);
    return data
      ? new Response(Buffer.from(data), { headers: { "content-length": String(data.byteLength) } })
      : new Response("", { status: 502 });
  }) as typeof fetch;

  /** 每次都新建，等于重启过一次。 */
  const pull = (): Promise<void> =>
    new ReleasePuller({
      runningVersion: () => running,
      pendingVersion: () => pending,
      mirror: () => mirror,
      lineLists: new LineListStore({ fetchImpl, cacheFile: join(dir, "lines.json") }),
      notify: async (notice) => {
        notices.push(notice);
      },
      incomingDir: incoming,
      stateFile: join(dir, "state.json"),
      fetchImpl,
    }).runOnce();

  const files = (): string[] => (existsSync(incoming) ? readdirSync(incoming).sort() : []);
  const downloads = (): string[] =>
    requested.filter((url) => url.includes("/releases/download/"));

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "release-puller-"));
    incoming = join(dir, "incoming");
    running = "1.6.0";
    pending = undefined;
    mirror = "direct";
    requested = [];
    notices = [];
    served = () => body;
    publish("1.10.0", Buffer.from("new package"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("有新版本就把包和标记放进投递箱", async () => {
    await pull();
    expect(files()).toEqual(["deploy-1.10.0.json", "deploy-1.10.0.tgz"]);
    expect(readFileSync(join(incoming, "deploy-1.10.0.tgz"), "utf8")).toBe("new package");
    expect(JSON.parse(readFileSync(join(incoming, "deploy-1.10.0.json"), "utf8"))).toEqual({
      version: "1.10.0",
      sha256: sha256(body),
    });
  });

  it("同一个包只拉一次：取消后不会又冒出来；重新发布过的才再拉", async () => {
    await pull();
    rmSync(incoming, { recursive: true });
    await pull();
    expect(files()).toEqual([]);

    publish("1.10.0", Buffer.from("rebuilt package"));
    // 上次校验失败只留下了标记
    mkdirSync(incoming);
    writeFileSync(join(incoming, "deploy-1.10.0.json"), "{}");
    await pull();
    expect(readFileSync(join(incoming, "deploy-1.10.0.tgz"), "utf8")).toBe("rebuilt package");
  });

  it("回滚到旧版本后，不把刚换下来的版本又拉回来", async () => {
    running = "1.10.0";
    await pull();
    running = "1.6.0";
    await pull();
    expect(downloads()).toEqual([]);
  });

  it("比正在运行的旧就不下", async () => {
    running = "1.11.0";
    await pull();
    expect(downloads()).toEqual([]);
  });

  it("SSH 已传到或正在等宽限期时不重复下", async () => {
    pending = "1.10.0";
    await pull();
    expect(downloads()).toEqual([]);
  });

  it.each([
    ["部署包尚未附上", { name: "other.tgz" }],
    ["还在上传", { state: "starter" }],
    ["没有 SHA-256", { digest: null }],
    ["地址不是本仓库的", { browser_download_url: "https://example.com/deploy-1.10.0.tgz" }],
    ["大得离谱", { size: 1024 ** 4 }],
  ])("%s：先不动，下一轮再显示", async (_name, asset) => {
    publish("1.10.0", body, asset);
    await pull();
    expect(downloads()).toEqual([]);
    publish("1.10.0", body);
    await pull();
    expect(files()).toHaveLength(2);
  });

  it("镜像给的内容不对就切换条目，投递箱里只会有对的", async () => {
    mirror = "auto";
    const good = body;
    served = (url) =>
      url.startsWith("https://github.com/") ? undefined
      : url.startsWith("https://gh-proxy.com/") ? good
      : Buffer.from("bad package");
    await pull();
    expect(readFileSync(join(incoming, "deploy-1.10.0.tgz"), "utf8")).toBe("new package");
  });

  it("一直下不成：什么都不放，第三次私信一次", async () => {
    served = () => Buffer.from("bad package");
    const puller = new ReleasePuller({
      runningVersion: () => running,
      pendingVersion: () => undefined,
      mirror: () => "direct",
      lineLists: new LineListStore({ fetchImpl, cacheFile: join(dir, "lines.json") }),
      notify: async (notice) => {
        notices.push(notice);
      },
      incomingDir: incoming,
      stateFile: join(dir, "state.json"),
      fetchImpl,
    });
    for (let time = 0; time < 5; time += 1) {
      await puller.runOnce();
    }
    expect(files()).toEqual([]);
    expect(notices.map(({ kind }) => kind)).toEqual(["download-failed"]);
    served = () => body;
    await puller.runOnce();
    expect(files()).toHaveLength(2);
  });

  it("下好了但存不下：同样算失败，第三次私信，不留半个文件；能存了就继续", async () => {
    // 正式文件名被一个目录占着，改名一定失败
    mkdirSync(join(incoming, "deploy-1.10.0.tgz", "x"), { recursive: true });
    const puller = new ReleasePuller({
      runningVersion: () => running,
      pendingVersion: () => undefined,
      mirror: () => "direct",
      lineLists: new LineListStore({ fetchImpl, cacheFile: join(dir, "lines.json") }),
      notify: async (notice) => {
        notices.push(notice);
      },
      incomingDir: incoming,
      stateFile: join(dir, "state.json"),
      fetchImpl,
    });
    for (let time = 0; time < 4; time += 1) {
      await puller.runOnce();
    }
    expect(notices.map(({ kind }) => kind)).toEqual(["download-failed"]);
    expect(files()).toEqual(["deploy-1.10.0.tgz"]);

    rmSync(join(incoming, "deploy-1.10.0.tgz"), { recursive: true });
    await puller.runOnce();
    expect(files()).toEqual(["deploy-1.10.0.json", "deploy-1.10.0.tgz"]);
  });
});
