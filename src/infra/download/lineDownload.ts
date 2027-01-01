import { createHash } from "node:crypto";

import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import { orderLines, type Line, type ProbeOptions } from "./lines.js";

const log = getLogger("download-lines");

/** 测速时最多同时测几条线路。 */
const PROBE_CONCURRENCY = 4;
/** 这么久一个字节都没来，就当断了。 */
const IDLE_TIMEOUT_MS = 30_000;

export interface LineFile {
  /** 可信的大小与 SHA-256：写在程序里，不从清单或镜像取。 */
  size: number;
  sha256: string;
}

export interface DownloadOptions {
  fetchImpl?: typeof fetch | undefined;
  now?: (() => number) | undefined;
}

class TooSlow extends Error {
  public constructor(public readonly speed: number) {
    super("速度过慢，切换到下一条线路");
  }
}

/** 响应里说的整个文件的大小；没说就是 undefined。 */
function totalSize(response: Response): number | undefined {
  const told =
    response.status === 206
      ? response.headers.get("content-range")?.split("/").pop()
      : response.headers.get("content-length");
  return told && /^\d+$/u.test(told) ? Number(told) : undefined;
}

/** 请求从 `from` 到 `to` 的一段；大小和可信的对不上就抛错（多半是一页报错）。 */
async function requestPart(
  fetchImpl: typeof fetch,
  line: Line,
  size: number,
  range: string,
  signal: AbortSignal,
): Promise<Response & { body: ReadableStream<Uint8Array> }> {
  const response = await fetchImpl(line.url, {
    headers: { Range: `bytes=${range}`, "Accept-Encoding": "identity" },
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status}`);
  }
  if (response.url && !response.url.startsWith("https://")) {
    throw new Error("重定向到非 https 地址");
  }
  if (totalSize(response) !== size) {
    throw new Error("文件大小不一致");
  }
  return response as Response & { body: ReadableStream<Uint8Array> };
}

/** 真的下一小段，返回每秒字节数；不通是 0。到点没下完按已经下到的算。 */
async function measure(
  line: Line,
  size: number,
  probe: ProbeOptions,
  fetchImpl: typeof fetch,
  now: () => number,
): Promise<number> {
  const want = Math.min(probe.bytes, size);
  const begin = now();
  const control = new AbortController();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    control.abort();
  }, probe.timeout_ms);
  let have = 0;
  try {
    const { body } = await requestPart(
      fetchImpl,
      line,
      size,
      `0-${want - 1}`,
      control.signal,
    );
    for await (const chunk of body) {
      have += chunk.byteLength;
      if (have >= want) {
        break;
      }
    }
    if (have < want) {
      return 0;
    }
  } catch {
    if (!late) {
      return 0;
    }
  } finally {
    clearTimeout(timer);
    control.abort();
  }
  return Math.min(have, want) / Math.max((now() - begin) / 1000, 0.001);
}

/** 测速排先后；只有一条线路、或文件比测速那一小段还小，就不测。 */
async function fastest(
  lines: readonly Line[],
  size: number,
  probe: ProbeOptions,
  fetchImpl: typeof fetch,
  now: () => number,
): Promise<Line[]> {
  if (lines.length < 2 || size <= probe.bytes) {
    return [...lines];
  }
  const speeds: Record<string, number> = {};
  const waiting = [...lines];
  const work = async (): Promise<void> => {
    for (let line = waiting.shift(); line; line = waiting.shift()) {
      speeds[line.id] = await measure(line, size, probe, fetchImpl, now);
    }
  };
  await Promise.all(Array.from({ length: PROBE_CONCURRENCY }, work));
  log.info("download lines measured", { bytesPerSecond: speeds });
  return orderLines(lines, speeds);
}

/** 已经下到的部分；换线路时从断的地方接着下。 */
class Received {
  private chunks: Uint8Array[] = [];
  public length = 0;

  public add(chunk: Uint8Array): void {
    this.chunks.push(chunk);
    this.length += chunk.byteLength;
  }

  public clear(): void {
    this.chunks = [];
    this.length = 0;
  }

  public join(): Uint8Array {
    return Buffer.concat(this.chunks, this.length);
  }
}

/**
 * 从一条线路接着下到完。
 *
 * `probe` 给了就看速度：连着 `slow_seconds` 都慢于 `min_bytes_per_second` 时抛 `TooSlow`。
 */
async function receive(
  line: Line,
  size: number,
  received: Received,
  probe: ProbeOptions | undefined,
  fetchImpl: typeof fetch,
  now: () => number,
): Promise<void> {
  const control = new AbortController();
  let idle = setTimeout(() => control.abort(), IDLE_TIMEOUT_MS);
  let windowStart = now();
  let windowBytes = 0;
  let slowCheck: NodeJS.Timeout | undefined;
  let tooSlow: TooSlow | undefined;
  if (probe) {
    slowCheck = setInterval(() => {
      const speed = windowBytes / Math.max((now() - windowStart) / 1000, 0.001);
      if (speed < probe.min_bytes_per_second) {
        tooSlow = new TooSlow(speed);
        control.abort();
      }
      windowStart = now();
      windowBytes = 0;
    }, probe.slow_seconds * 1000);
  }
  try {
    const response = await requestPart(
      fetchImpl,
      line,
      size,
      `${received.length}-`,
      control.signal,
    );
    const start = /^bytes (\d+)-/u.exec(
      response.headers.get("content-range") ?? "",
    )?.[1];
    if (response.status !== 206) {
      // 不认 Range：从头下
      received.clear();
    } else if (Number(start) !== received.length) {
      throw new Error("续传位置不正确");
    }
    for await (const chunk of response.body) {
      clearTimeout(idle);
      idle = setTimeout(() => control.abort(), IDLE_TIMEOUT_MS);
      received.add(chunk);
      windowBytes += chunk.byteLength;
      if (received.length > size) {
        received.clear();
        throw new Error("下载内容超出文件大小");
      }
    }
    if (received.length < size) {
      throw new Error("下载中断");
    }
  } catch (error) {
    throw tooSlow ?? error;
  } finally {
    clearTimeout(idle);
    clearInterval(slowCheck);
    control.abort();
  }
}

/** 下完了核对整个文件；对不上就清空，返回 undefined。 */
function takeVerified(received: Received, sha256: string): Uint8Array | undefined {
  const data = received.join();
  if (createHash("sha256").update(data).digest("hex") === sha256) {
    return data;
  }
  received.clear();
  return undefined;
}

/**
 * 从几条线路里挑最快的下载，出错或太慢就换下一条，最后核对 SHA-256。
 *
 * 每条线路各试一次；因为慢换掉的不算失败，别的都不行时回到其中最快的那条下完。
 * 都不行就抛错。测速结果和「歇一会儿」都不跨次保存：文件下成功后不会再下，失败后本来就要重测。
 */
export async function downloadFromLines(
  lines: readonly Line[],
  file: LineFile,
  probe: ProbeOptions,
  options: DownloadOptions = {},
): Promise<Uint8Array> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const received = new Received();
  const slow: Array<{ line: Line; speed: number }> = [];
  const problems: string[] = [];

  const attempt = async (line: Line, patient: boolean): Promise<Uint8Array | undefined> => {
    try {
      const watch = patient ? undefined : probe;
      const resumed = received.length > 0;
      await receive(line, file.size, received, watch, fetchImpl, now);
      let data = takeVerified(received, file.sha256);
      if (!data && resumed) {
        // 坏的可能是前面线路下的那一段：这条从头再下一次
        await receive(line, file.size, received, watch, fetchImpl, now);
        data = takeVerified(received, file.sha256);
      }
      if (!data) {
        throw new Error("SHA-256 不一致");
      }
      log.info("download finished", { line: line.id, bytes: data.byteLength });
      return data;
    } catch (error) {
      if (error instanceof TooSlow) {
        slow.push({ line, speed: error.speed });
      }
      problems.push(`${line.id}：${formatError(error)}`);
      log.warn("download line failed", { line: line.id, error: formatError(error) });
      return undefined;
    }
  };

  const ordered = await fastest(lines, file.size, probe, fetchImpl, now);
  for (const [index, line] of ordered.entries()) {
    // 只剩这一条没试过时，再慢也接着下
    const data = await attempt(line, index === ordered.length - 1);
    if (data) {
      return data;
    }
  }
  slow.sort((left, right) => right.speed - left.speed);
  for (const { line } of [...slow]) {
    const data = await attempt(line, true);
    if (data) {
      return data;
    }
  }
  log.warn("download failed on every line", { problems });
  throw new Error("所有下载线路均失败，请稍后重试");
}
