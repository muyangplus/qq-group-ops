import { describe, expect, it } from "vitest";

import { FetchTransport } from "../src/infra/qq/fetchTransport.js";

describe("FetchTransport", () => {
  it("sends JSON and parses JSON responses", async () => {
    const calls: Array<{ input: string | URL | Request; init?: RequestInit }> = [];
    const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ input, init });
      return {
        status: 200,
        headers: new Headers({ "Retry-After": "2" }),
        text: async () => JSON.stringify({ ok: true }),
      } as Response;
    }) as typeof fetch;

    const transport = new FetchTransport(fakeFetch, 1000);
    const response = await transport.request(
      "POST",
      "https://example.test",
      { "Content-Type": "application/json" },
      { a: 1 },
    );

    expect(response.statusCode).toBe(200);
    expect(response.jsonData).toEqual({ ok: true });
    expect(response.headers?.["retry-after"]).toBe("2");
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ a: 1 }));
    expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["空响应体", new Response("", { status: 200 }), 200, ""],
    ["204", new Response(null, { status: 204 }), 204, ""],
    [
      "网关的 HTML 错误页",
      new Response("<html>502</html>", { status: 502 }),
      502,
      "<html>502</html>",
    ],
  ])("%s：保留状态码，不抛错", async (_name, reply, statusCode, text) => {
    const transport = new FetchTransport((async () => reply) as typeof fetch);
    const response = await transport.request("DELETE", "https://example.test", {});
    expect(response).toMatchObject({ statusCode, jsonData: null, text });
  });

  it("aborts requests on timeout", async () => {
    const fakeFetch = ((
      _input: string | URL | Request,
      init?: RequestInit,
    ) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      })) as typeof fetch;

    const transport = new FetchTransport(fakeFetch, 5);

    await expect(
      transport.request("GET", "https://example.test", {}),
    ).rejects.toThrow(/aborted/u);
  });
});
