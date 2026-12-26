import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { formatError } from "../../kernel/errors.js";
import { getLogger } from "../../kernel/logger.js";
import { bestLineList, readLineList, type LineList } from "./lines.js";
import builtIn from "./lines.json" with { type: "json" };

const log = getLogger("download-lines");

/** 线路清单的正式地址。 */
export const LINE_LIST_URL = "https://www.muyangplus.top/dl/lines.json";
/** 取到的清单存在这里，取不到时用。 */
export const LINE_LIST_CACHE_FILE = join("data", "download-lines.json");

const FRESH_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3_000;
const BUILT_IN = JSON.stringify(builtIn);

interface SavedList {
  text: string;
  etag: string;
  /** 上次取到（含 304）的时刻，毫秒。 */
  fetchedAt: number;
}

export interface LineListStoreOptions {
  fetchImpl?: typeof fetch | undefined;
  cacheFile?: string | undefined;
  now?: (() => number) | undefined;
}

/** 线路清单：官网取的、上次存的、程序内置的三份里挑一份用。 */
export class LineListStore {
  private readonly fetchImpl: typeof fetch;
  private readonly cacheFile: string;
  private readonly now: () => number;
  private saved: SavedList | undefined;

  public constructor(options: LineListStoreOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.cacheFile = options.cacheFile ?? LINE_LIST_CACHE_FILE;
    this.now = options.now ?? Date.now;
    this.saved = this.readSaved();
  }

  /** 不联网，直接给手头最合适的一份（设置页列镜像用）。 */
  public current(): LineList {
    return bestLineList(this.freshText(), this.saved?.text, BUILT_IN);
  }

  /** 下载之前调用：6 小时内取过就不再取；取不到不算出错，用手头的。 */
  public async refresh(): Promise<LineList> {
    if (this.freshText() === undefined) {
      try {
        await this.fetchLatest();
      } catch (error) {
        log.info("download line list unavailable, using the local one", {
          error: formatError(error),
        });
      }
    }
    return this.current();
  }

  private freshText(): string | undefined {
    const { saved } = this;
    const age = saved ? this.now() - saved.fetchedAt : Infinity;
    return saved && age >= 0 && age < FRESH_MS ? saved.text : undefined;
  }

  private async fetchLatest(): Promise<void> {
    const { saved } = this;
    const response = await this.fetchImpl(LINE_LIST_URL, {
      headers: saved?.etag ? { "If-None-Match": saved.etag } : {},
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response.status === 304 && saved) {
      this.save({ ...saved, fetchedAt: this.now() });
      return;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (response.url && !response.url.startsWith("https://")) {
      throw new Error("跳到了不是 https 的地址");
    }
    const text = await response.text();
    const { version } = readLineList(text);
    this.save({
      text,
      etag: response.headers.get("etag") ?? "",
      fetchedAt: this.now(),
    });
    log.info("download line list fetched", { version });
  }

  private save(saved: SavedList): void {
    this.saved = saved;
    try {
      mkdirSync(dirname(this.cacheFile), { recursive: true });
      writeFileSync(this.cacheFile, JSON.stringify(saved));
    } catch (error) {
      log.warn("download line list not saved", { error: formatError(error) });
    }
  }

  private readSaved(): SavedList | undefined {
    try {
      const saved = JSON.parse(readFileSync(this.cacheFile, "utf8")) as SavedList;
      readLineList(saved.text);
      return {
        text: saved.text,
        etag: typeof saved.etag === "string" ? saved.etag : "",
        fetchedAt: Number(saved.fetchedAt) || 0,
      };
    } catch {
      // 没存过或存坏了：用内置的
      return undefined;
    }
  }
}
