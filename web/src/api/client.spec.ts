import { afterEach, describe, expect, it } from "vitest";

import { api } from "@/api/client";
import { type FetchStub, stubFetch } from "@/test/fetch";

describe("读请求合并", () => {
  let fetch: FetchStub;
  afterEach(() => fetch.restore());

  it("同一时刻要同一个地址只发一次；回来之后再要会重新发", async () => {
    fetch = stubFetch(() => ({ body: { n: 1 } }));
    const [a, b] = await Promise.all([api.get("/api/x"), api.get("/api/x"), api.get("/api/y")]);
    expect(a).toEqual(b);
    expect(fetch.calls.map((call) => call.path)).toEqual(["/api/x", "/api/y"]);

    await api.get("/api/x");
    expect(fetch.calls).toHaveLength(3);
  });

  it("中间有写操作时不合并：写完读到的一定是新的", async () => {
    fetch = stubFetch(() => ({}));
    const before = api.get("/api/x");
    const write = api.post("/api/x/approve");
    const during = api.get("/api/x");
    await write;
    const after = api.get("/api/x");
    await Promise.all([before, during, after]);
    expect(fetch.calls.filter((call) => call.method === "GET")).toHaveLength(3);
  });

  it("失败的读请求不留着：再点一次会重新发", async () => {
    let status = 500;
    fetch = stubFetch(() => ({ status }));
    await expect(api.get("/api/x")).rejects.toThrow("HTTP 500");
    status = 200;
    await expect(api.get("/api/x")).resolves.toEqual({});
  });
});
