import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadFromLines } from "../src/infra/download/lineDownload.js";
import { LINE_LIST_URL, LineListStore } from "../src/infra/download/lineList.js";
import {
  bestLineList,
  chooseLines,
  linesFor,
  mirrorsFor,
  orderLines,
  readLineList,
  type Line,
  type ProbeOptions,
} from "../src/infra/download/lines.js";

/** 各程序共用的一份例子：别的实现也拿它对，不要改。 */
const cases = JSON.parse(
  readFileSync(new URL("fixtures/download-lines-cases.json", import.meta.url), "utf8"),
) as {
  ways: Array<{ 说明: string; list: unknown; urls: Record<string, string>; ways: Line[] }>;
  choose: Array<{ source: string; mirror: string; ids: string[] | null }>;
  refuse: unknown[];
  probe: Array<Record<string, unknown>>;
  best: Array<{ 说明: string; fetched: number | null; saved: number; built_in: number; version: number }>;
  order: Array<{ 说明: string; speeds: Record<string, number>; order: string[] }>;
};

const listText = (version: number, mirrors: unknown[] = []): string =>
  JSON.stringify({
    schema: 1,
    version,
    sources: [
      { id: "github", bases: { raw: "https://raw.githubusercontent.com/" }, mirrors },
    ],
  });

describe("线路清单：共用的例子", () => {
  it.each(cases.ways)("拼地址：$说明", ({ list, urls, ways }) => {
    const lines = linesFor(readLineList(JSON.stringify(list)), urls);
    expect(lines.map(({ id, url }) => ({ id, url }))).toEqual(ways);
  });

  it.each(cases.choose)("选线路：来源 $source，镜像 $mirror", ({ source, mirror, ids }) => {
    const { list, urls } = cases.ways[0]!;
    const lines = linesFor(readLineList(JSON.stringify(list)), urls);
    if (ids === null) {
      expect(() => chooseLines(lines, source, mirror)).toThrow();
    } else {
      expect(chooseLines(lines, source, mirror).map(({ id }) => id)).toEqual(ids);
    }
  });

  it.each(cases.refuse.map((list) => [JSON.stringify(list)]))("不认得的不用：%s", (text) => {
    expect(() => readLineList(text)).toThrow();
  });

  it("测速参数超出范围的用默认值", () => {
    for (const { told, ...expected } of cases.probe) {
      const text = JSON.stringify({ schema: 1, version: 1, sources: [], probe: told });
      expect(readLineList(text).probe).toMatchObject(expected);
    }
  });

  it.each(cases.best)("用哪一份：$说明", ({ fetched, saved, built_in, version }) => {
    const got = bestLineList(
      fetched === null ? undefined : listText(fetched),
      listText(saved),
      listText(built_in),
    );
    expect(got.version).toBe(version);
  });

  it.each(cases.order)("排先后：$说明", ({ speeds, order }) => {
    const lines = Object.keys(speeds).map((id) => ({ id, name: id, url: "" }));
    expect(orderLines(lines, speeds).map(({ id }) => id)).toEqual(order);
  });
});

describe("LineListStore", () => {
  const dirs: string[] = [];
  const cacheFile = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "qq-group-ops-lines-"));
    dirs.push(dir);
    return join(dir, "lines.json");
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("没取过时用内置的，GitHub 有镜像可选", () => {
    const list = new LineListStore({ cacheFile: cacheFile() }).current();
    expect(list.version).toBeGreaterThan(0);
    expect(mirrorsFor(list, "github", "raw").length).toBeGreaterThan(0);
  });

  it("6 小时内只取一次，过后带 ETag 再问；重启后接着用存下的", async () => {
    const file = cacheFile();
    let now = 1_000_000;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(listText(900), { headers: { etag: '"a"' } }))
      .mockResolvedValue(new Response(null, { status: 304 }));
    const store = new LineListStore({ fetchImpl, cacheFile: file, now: () => now });

    expect((await store.refresh()).version).toBe(900);
    await store.refresh();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(LINE_LIST_URL);

    now += 7 * 3_600_000;
    const restarted = new LineListStore({ fetchImpl, cacheFile: file, now: () => now });
    expect((await restarted.refresh()).version).toBe(900);
    expect(fetchImpl.mock.calls[1]?.[1].headers).toEqual({ "If-None-Match": '"a"' });
    await restarted.refresh();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("取不到、取到坏的、存坏了，都用内置的", async () => {
    const file = cacheFile();
    writeFileSync(file, "{坏的");
    const builtIn = new LineListStore({ cacheFile: cacheFile() }).current().version;
    for (const reply of [
      async () => new Response("", { status: 404 }),
      async () => new Response("<html>"),
      async () => {
        throw new Error("offline");
      },
    ]) {
      const store = new LineListStore({
        fetchImpl: reply as unknown as typeof fetch,
        cacheFile: file,
      });
      expect((await store.refresh()).version).toBe(builtIn);
    }
  });
});

describe("downloadFromLines", () => {
  const data = Buffer.from(Array.from({ length: 200_000 }, (_, index) => index % 251));
  const file = {
    size: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
  const probe: ProbeOptions = {
    bytes: 65536,
    timeout_ms: 300,
    ttl_hours: 24,
    min_bytes_per_second: 20480,
    slow_seconds: 0.2,
    rest_minutes: 60,
  };
  const servers: Server[] = [];
  /** 每条线路收到的 Range，按先后。 */
  const asked: Array<[string, string]> = [];

  afterEach(async () => {
    asked.length = 0;
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  /** 起一条本机线路；`behave` 决定怎么回。 */
  async function line(id: string, behave: RequestListener): Promise<Line> {
    const server = createServer((request, response) => {
      asked.push([id, String(request.headers.range)]);
      behave(request, response);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    return { id, name: id, url: `http://127.0.0.1:${port}/f` };
  }

  /** 本机测试服务器是 http：把响应地址抹掉，不触发「必须 https」。 */
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const response = await fetch(url, init);
    Object.defineProperty(response, "url", { value: "" });
    return response;
  }) as unknown as typeof fetch;

  const rangeOf = (header: string | undefined): [number, number] => {
    const match = /^bytes=(\d+)-(\d*)$/u.exec(header ?? "")!;
    return [Number(match[1]), match[2] ? Number(match[2]) : data.length - 1];
  };

  /** 正常支持 Range；`body` 可以换成坏内容，`stopAfter` 是真下载时发多少就断。 */
  const good =
    (body: Buffer = data, stopAfter?: number): RequestListener =>
    (request, response) => {
      const [from, to] = rangeOf(request.headers.range);
      response.writeHead(206, {
        "content-range": `bytes ${from}-${to}/${data.length}`,
        "content-length": to - from + 1,
      });
      const part = body.subarray(from, to + 1);
      if (stopAfter !== undefined && to === data.length - 1) {
        response.write(part.subarray(0, stopAfter), () =>
          setTimeout(() => response.destroy(), 20),
        );
      } else {
        response.end(part);
      }
    };

  /** 测速正常，真下载时发一点就不动了。 */
  const stalls: RequestListener = (request, response) => {
    const [from, to] = rangeOf(request.headers.range);
    if (to !== data.length - 1) {
      good()(request, response);
      return;
    }
    response.writeHead(206, { "content-range": `bytes ${from}-${to}/${data.length}` });
    response.write(data.subarray(from, from + 1000));
  };

  const fails =
    (status: number): RequestListener =>
    (_request, response) => {
      response.writeHead(status).end();
    };

  const run = (lines: Line[]): Promise<Uint8Array> =>
    downloadFromLines(lines, file, probe, { fetchImpl });

  it("只有一条线路时不测速，直接下", async () => {
    const got = await run([await line("a", good())]);
    expect(Buffer.from(got).equals(data)).toBe(true);
    expect(asked).toEqual([["a", "bytes=0-"]]);
  });

  it("测不通的排到后面，用测通的那条", async () => {
    await run([await line("a", fails(404)), await line("b", good())]);
    expect(asked.at(-1)).toEqual(["b", "bytes=0-"]);
  });

  it("大小不对的当作不通（多半是一页报错）", async () => {
    const page: RequestListener = (_request, response) => {
      response.end("<html>");
    };
    await run([await line("a", page), await line("b", good())]);
    expect(asked.at(-1)).toEqual(["b", "bytes=0-"]);
  });

  it("中途断开就换一条，从断的地方接着下", async () => {
    // 用很大的差距保证先走 a：b 测不通但真下载能用
    let calls = 0;
    const lateGood: RequestListener = (request, response) => {
      calls += 1;
      (calls === 1 ? fails(429) : good())(request, response);
    };
    const got = await run([await line("a", good(data, 5000)), await line("b", lateGood)]);
    expect(Buffer.from(got).equals(data)).toBe(true);
    expect(asked.at(-1)).toEqual(["b", "bytes=5000-"]);
  });

  it("太慢就换一条，别的都不行时回到它", async () => {
    const got = run([await line("a", stalls), await line("b", fails(500))]);
    // a 换掉、b 不通之后回到 a：从已经下到的地方接着要
    await vi.waitFor(() =>
      expect(asked.filter(([id, range]) => id === "a" && range === "bytes=1000-")).toHaveLength(1),
    );
    for (const server of servers) {
      server.closeAllConnections();
    }
    await expect(got).rejects.toThrow("每条下载线路都没下成");
  });

  it("前一条给了坏内容又断开：后一条接着下对不上，就从头再下一次", async () => {
    let calls = 0;
    const lateGood: RequestListener = (request, response) => {
      calls += 1;
      (calls === 1 ? fails(429) : good())(request, response);
    };
    const bad = Buffer.alloc(data.length, 7);
    const got = await run([await line("a", good(bad, 5000)), await line("b", lateGood)]);
    expect(Buffer.from(got).equals(data)).toBe(true);
    expect(asked.slice(-2)).toEqual([
      ["b", "bytes=5000-"],
      ["b", "bytes=0-"],
    ]);
  });

  it("内容对不上 SHA-256 就不收", async () => {
    const bad = Buffer.alloc(data.length, 7);
    await expect(run([await line("a", good(bad))])).rejects.toThrow("每条下载线路都没下成");
  });

  it("不认 Range 的线路也能下，从头来", async () => {
    const whole: RequestListener = (_request, response) => {
      response.writeHead(200, { "content-length": data.length }).end(data);
    };
    const got = await run([await line("a", whole)]);
    expect(Buffer.from(got).equals(data)).toBe(true);
  });
});
