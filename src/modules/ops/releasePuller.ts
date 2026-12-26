import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { formatError } from "../../bot/commandKit.js";
import { downloadFromLines } from "../../infra/download/lineDownload.js";
import type { LineListStore } from "../../infra/download/lineList.js";
import { chooseLines, linesFor } from "../../infra/download/lines.js";
import { getLogger } from "../../kernel/logger.js";
import type { InstallNotice } from "./deployTypes.js";
import { INCOMING_DIR } from "./packageInbox.js";

const log = getLogger("release-puller");

/** 从哪个仓库的 Release 取安装包。 */
export const RELEASE_REPO = "muyangplus/qq-group-ops";
/** 多久问一次 GitHub。不登录时每个 IP 每小时只能问 60 次。 */
export const RELEASE_CHECK_INTERVAL_MS = 10 * 60_000;
/** 记着上一个处理过的安装包：取消或回滚之后不会又把它拉回来。 */
export const RELEASE_PULL_STATE_FILE = join("data", "release-pull.json");

const API_ORIGIN = "https://api.github.com/";
const API_TIMEOUT_MS = 15_000;
/** 比这还大的不下：现在的包只有几 MB。 */
const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;
/** 同一个包连着几次没下成就私信超管。 */
const FAILURES_BEFORE_NOTICE = 3;

interface ReleasePackage {
  version: string;
  url: string;
  size: number;
  sha256: string;
}

export interface ReleasePullerOptions {
  runningVersion: () => string;
  /** 正在等宽限期的版本；没有就是 `undefined`。 */
  pendingVersion: () => string | undefined;
  /** 「下载镜像」的当前值。 */
  mirror: () => string;
  lineLists: Pick<LineListStore, "current" | "refresh">;
  notify: (notice: InstallNotice) => Promise<void>;
  incomingDir?: string | undefined;
  stateFile?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
}

/**
 * 自己从 GitHub Release 下载安装包（ADR-0114）。
 *
 * 只负责把包和投递标记放进 `incoming/`，之后的校验、提醒、替换仍由 `DeployInstaller` 做。
 * 版本号、大小和 SHA-256 只从 GitHub 官方接口直连取，镜像只用来传文件。
 */
export class ReleasePuller {
  private readonly incomingDir: string;
  private readonly stateFile: string;
  private readonly fetchImpl: typeof fetch;
  private inFlight: Promise<void> | undefined;
  private failures = { sha256: "", count: 0 };

  public constructor(private readonly options: ReleasePullerOptions) {
    this.incomingDir = options.incomingDir ?? INCOMING_DIR;
    this.stateFile = options.stateFile ?? RELEASE_PULL_STATE_FILE;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /** 查一次，有新版本就下载。上一次还没下完时等同一次。 */
  public runOnce(): Promise<void> {
    this.inFlight ??= this.check().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async check(): Promise<void> {
    const found = await this.latest();
    if (!found || this.handled() === found.sha256) {
      return;
    }
    const order = compareVersions(found.version, this.options.runningVersion());
    if (order === 0) {
      // 正在跑的就是它：记下来，以后回滚到旧版本时不会又拉一遍
      this.remember(found);
    }
    if (order === undefined || order <= 0) {
      return;
    }
    if (this.delivered(found.version)) {
      this.remember(found);
      return;
    }
    let data: Uint8Array;
    try {
      data = await this.download(found);
    } catch (error) {
      await this.reportFailure(found, error);
      return;
    }
    // 下载期间 SSH 可能已经传到了
    if (!this.delivered(found.version)) {
      this.deliver(found, data);
      log.info("release package pulled", { version: found.version, bytes: found.size });
    }
    this.remember(found);
  }

  /** 最新的正式 Release；安装包还没传上去时是 `undefined`。 */
  private async latest(): Promise<ReleasePackage | undefined> {
    const response = await this.fetchImpl(
      `${API_ORIGIN}repos/${RELEASE_REPO}/releases/latest`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "qq-group-ops",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      },
    );
    if (response.status === 404) {
      return undefined;
    }
    if (!response.ok) {
      throw new Error(`GitHub 接口返回 HTTP ${response.status}`);
    }
    if (response.url && !response.url.startsWith(API_ORIGIN)) {
      throw new Error("GitHub 接口跳到了别的地址");
    }
    return readRelease(await response.json());
  }

  private async download(found: ReleasePackage): Promise<Uint8Array> {
    const { lineLists } = this.options;
    const mirror = this.options.mirror();
    // 直连用不到清单，不用去取
    const list = mirror === "direct" ? lineLists.current() : await lineLists.refresh();
    const lines = chooseLines(linesFor(list, { github: found.url }), "github", mirror);
    return downloadFromLines(lines, found, list.probe, { fetchImpl: this.fetchImpl });
  }

  /** 这个版本已经在投递箱里，或正在等宽限期。校验失败会只留下标记，不算。 */
  private delivered(version: string): boolean {
    const base = join(this.incomingDir, `deploy-${version}`);
    return (
      this.options.pendingVersion() === version ||
      (existsSync(`${base}.tgz`) && existsSync(`${base}.json`))
    );
  }

  /** 先放包，标记最后落地；都先写临时名再改名，安装器不会看到半个文件。 */
  private deliver({ version, sha256 }: ReleasePackage, data: Uint8Array): void {
    mkdirSync(this.incomingDir, { recursive: true });
    const base = join(this.incomingDir, `deploy-${version}`);
    replaceFile(`${base}.tgz`, data);
    replaceFile(`${base}.json`, `${JSON.stringify({ version, sha256 }, null, 2)}\n`);
  }

  private async reportFailure(found: ReleasePackage, error: unknown): Promise<void> {
    const count = this.failures.sha256 === found.sha256 ? this.failures.count + 1 : 1;
    this.failures = { sha256: found.sha256, count };
    log.warn("release package download failed", {
      version: found.version,
      count,
      error: formatError(error),
    });
    if (count === FAILURES_BEFORE_NOTICE) {
      await this.options.notify({
        title: "新版本没有下载下来",
        lines: [
          `**目标版本**：v${found.version}`,
          `**原因**：${formatError(error)}`,
          "",
          "机器人照常运行，每 10 分钟会再试一次。",
          "一直不行时，在 `/config` 里换一个 `downloadMirror`，或手动运行一次发布工作流，改由 SSH 上传。",
        ],
        kind: "download-failed",
        version: found.version,
      });
    }
  }

  private handled(): string | undefined {
    try {
      const saved = JSON.parse(readFileSync(this.stateFile, "utf8")) as { sha256?: unknown };
      return typeof saved.sha256 === "string" ? saved.sha256 : undefined;
    } catch {
      return undefined;
    }
  }

  private remember({ version, sha256 }: ReleasePackage): void {
    mkdirSync(dirname(this.stateFile), { recursive: true });
    replaceFile(this.stateFile, `${JSON.stringify({ version, sha256 }, null, 2)}\n`);
  }
}

function replaceFile(path: string, data: Uint8Array | string): void {
  const temporary = `${path}.pull`;
  writeFileSync(temporary, data);
  renameSync(temporary, path);
}

/** 从接口返回里读出安装包；还没传完、没有 SHA-256 或地址不对的都不算。 */
function readRelease(raw: unknown): ReleasePackage | undefined {
  const release = raw as { tag_name?: unknown; assets?: unknown };
  const version = /^v(\d+\.\d+\.\d+)$/u.exec(String(release?.tag_name))?.[1];
  if (version === undefined || !Array.isArray(release.assets)) {
    return undefined;
  }
  const name = `deploy-${version}.tgz`;
  const asset = (release.assets as Array<Record<string, unknown> | null>).find(
    (item) => item?.name === name && item.state === "uploaded",
  );
  if (!asset) {
    return undefined;
  }
  const sha256 = /^sha256:([0-9a-f]{64})$/u.exec(String(asset.digest))?.[1];
  const url = `https://github.com/${RELEASE_REPO}/releases/download/v${version}/${name}`;
  const size = Number(asset.size);
  if (
    sha256 === undefined ||
    asset.browser_download_url !== url ||
    !Number.isInteger(size) ||
    size <= 0 ||
    size > MAX_PACKAGE_BYTES
  ) {
    log.warn("release asset ignored", { version, size, hasDigest: sha256 !== undefined });
    return undefined;
  }
  return { version, url, size, sha256 };
}

/** `X.Y.Z` 比大小；有一边不是这个写法就是 `undefined`。 */
function compareVersions(left: string, right: string): number | undefined {
  const [a, b] = [left, right].map((text) =>
    /^\d+\.\d+\.\d+$/u.test(text) ? text.split(".").map(Number) : undefined,
  );
  if (!a || !b) {
    return undefined;
  }
  return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
}
