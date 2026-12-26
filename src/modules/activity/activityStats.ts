import { downloadFromLines, type LineFile } from "../../infra/download/lineDownload.js";
import { LineListStore } from "../../infra/download/lineList.js";
import { chooseLines, linesFor } from "../../infra/download/lines.js";
import {
  DEFAULT_ACTIVITY_STATS_FONT_URL,
  DEFAULT_DOWNLOAD_MIRROR,
  LEGACY_ACTIVITY_STATS_FONT_URL,
} from "../../kernel/config.js";
import { valueOf, type Provider } from "../../kernel/provider.js";
import type {
  Activity,
  ActivityRegistration,
} from "./activity.js";
import {
  FONT_FAMILY,
  log,
  STATS_FONT_CACHE_DIR,
  STATS_FONT_CACHE_FILE,
  STATS_FONT_DOWNLOAD_TIMEOUT_MS,
  STATS_FONT_FILE,
  STATS_FONT_WAIT_MS,
  SYSTEM_FONT_PATHS,
  ActivityStatsRenderInput,
  ActivityStatsServiceOptions,
  StatsImageApi,
  CanvasModule,
  ResolvedStatsFont,
  renderStatsImage,
  messageOf,
  defaultHasSystemFont,
  defaultReadFontFile,
  loadCanvasModule,
} from "./activityStatsCore.js";
import type { UserProfile } from "../profile/userProfiles.js";
import {
  mkdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import {
  dirname,
  join,
} from "node:path";

export { STATS_FONT_CACHE_FILE, STATS_IMAGE_WIDTH, SYSTEM_FONT_PATHS, buildStatsLayout, distributionOf, renderStatsImage, truncateText } from "./activityStatsCore.js";
export type { ActivityStatsRenderInput, ActivityStatsServiceOptions, CanvasModule, PixelCanvas, PixelContext, ResolvedStatsFont, StatsImageApi } from "./activityStatsCore.js";

/**
 * activityStats 服务主体（类型、常量与纯函数见 activityStatsCore.ts）。
 */

export class ActivityStatsService {
  private readonly api: StatsImageApi | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly hasSystemFont: (path: string) => boolean;
  private readonly readFontFile: (path: string) => Uint8Array | undefined;
  private readonly fontCacheDir: string;
  private readonly fontUrl: Provider<string>;
  private readonly downloadMirror: Provider<string>;
  private readonly lineLists: LineListStore;
  private readonly fontFile: LineFile;
  private readonly fontWaitMs: number;
  private readonly canvasLoader: () => Promise<CanvasModule>;
  private readonly renderFn: ((input: ActivityStatsRenderInput) => Promise<Buffer>) | undefined;
  private readonly now: () => Date;
  /** 字体解析结果（成功才缓存；失败允许下次重试下载）。 */
  private fontPromise: Promise<ResolvedStatsFont | undefined> | undefined;
  private fontProblem = "";

  public constructor(options: ActivityStatsServiceOptions = {}) {
    this.api = options.api;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.hasSystemFont = options.hasSystemFont ?? defaultHasSystemFont;
    this.readFontFile = options.readFontFile ?? defaultReadFontFile;
    this.fontCacheDir = options.fontCacheDir ?? STATS_FONT_CACHE_DIR;
    this.fontUrl = options.fontUrl ?? DEFAULT_ACTIVITY_STATS_FONT_URL;
    this.downloadMirror = options.downloadMirror ?? DEFAULT_DOWNLOAD_MIRROR;
    this.lineLists =
      options.lineLists ?? new LineListStore({ fetchImpl: options.fetchImpl });
    this.fontFile = options.fontFile ?? STATS_FONT_FILE;
    this.fontWaitMs = options.fontWaitMs ?? STATS_FONT_WAIT_MS;
    this.canvasLoader = options.canvasLoader ?? loadCanvasModule;
    this.renderFn = options.renderFn;
    this.now = options.now ?? (() => new Date());
  }

  /** 拿不到字体的原因（给人看的一句话）；没问题时是空串。 */
  public get problem(): string {
    return this.fontProblem;
  }

  /** 是否具备「把图片发到群里」的能力（管理卡据此生成按钮）。 */
  public get canSend(): boolean {
    return this.api !== undefined;
  }

  /**
   * 渲染统计图；拿不到依赖或字体时返回 `undefined`（调用方降级为文字统计卡）。
   *
   * **任何**异常都被吞掉并转成 `undefined`：统计图是可选的锦上添花，
   * 不能因为它出错就让活动回调失败。
   */
  public async render(
    activity: Activity,
    registrations: readonly ActivityRegistration[],
    profiles?: ReadonlyMap<string, UserProfile> | undefined,
    waitlistCount = 0,
  ): Promise<Buffer | undefined> {
    try {
      const font = await this.waitForFont();
      if (!font) {
        log.info("activity stats font unavailable, degrading to text stats");
        return undefined;
      }
      const canvas = await this.canvasLoader();
      // 名字要和画图时用的一致，否则用的是系统随便挑的字体
      canvas.GlobalFonts.registerFromPath(font.path, FONT_FAMILY);
      const render = this.renderFn ?? ((input) => renderStatsImage(canvas, input));
      return await render({
        activity,
        registrations,
        profiles,
        waitlistCount,
        now: this.now(),
      });
    } catch (error) {
      log.warn("activity stats render unavailable, degrading to text stats", {
        activityId: activity.activityId,
        error: messageOf(error),
      });
      return undefined;
    }
  }

  /**
   * 把渲染好的 PNG 上传并发到活动群（官方 `msg_type=7` 富媒体消息）。
   *
   * 未注入 API 或上传/发送失败时返回 `{ ok: false }`，由调用方降级为文字统计卡。
   */
  public async sendImageToGroup(
    groupId: string,
    png: Buffer,
    fileName: string,
  ): Promise<{ ok: boolean; detail: string }> {
    const api = this.api;
    if (!api) {
      return { ok: false, detail: "未装配群图片发送通道" };
    }
    try {
      const uploaded = await api.uploadGroupImage(groupId, fileName, png);
      const fileInfo = uploaded.file_info;
      if (typeof fileInfo !== "string" || fileInfo.length === 0) {
        return { ok: false, detail: "上传响应缺少 file_info" };
      }
      await api.sendGroupImage(groupId, fileInfo);
      log.info("activity stats image sent", { groupId, fileName });
      return { ok: true, detail: "" };
    } catch (error) {
      const detail = messageOf(error);
      log.warn("activity stats image delivery failed", { groupId, error: detail });
      return { ok: false, detail };
    }
  }

  /** 等字体，但不超过 `fontWaitMs`：到点先返回 `undefined`，下载在后台继续，下次出图就能用。 */
  private async waitForFont(): Promise<ResolvedStatsFont | undefined> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => {
        this.fontProblem = "字体还在下载，过一会儿再点一次";
        resolve(undefined);
      }, this.fontWaitMs);
    });
    try {
      return await Promise.race([this.resolveFont(), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 解析可用字体：系统路径优先 → 缓存文件 → 下载。
   *
   * 同时只解析一次；成功的结果一直用，失败的不留，下次重试。
   */
  private resolveFont(): Promise<ResolvedStatsFont | undefined> {
    this.fontPromise ??= this.resolveFontOnce()
      .catch((error: unknown) => {
        this.fontProblem = `字体没准备好：${messageOf(error)}`;
        log.warn("activity stats font resolution failed", {
          error: messageOf(error),
        });
        return undefined;
      })
      .then((font) => {
        if (font) {
          this.fontProblem = "";
        } else {
          this.fontPromise = undefined;
        }
        return font;
      });
    return this.fontPromise;
  }

  private async resolveFontOnce(): Promise<ResolvedStatsFont | undefined> {
    for (const path of SYSTEM_FONT_PATHS) {
      if (this.hasSystemFont(path)) {
        log.debug("activity stats using system font", { path });
        return { path, source: "system" };
      }
    }
    const cached = join(this.fontCacheDir, STATS_FONT_CACHE_FILE);
    if (this.readFontFile(cached)) {
      log.debug("activity stats using cached font", { path: cached });
      return { path: cached, source: "cache" };
    }
    const url = valueOf(this.fontUrl).trim();
    if (url.length === 0) {
      this.fontProblem = "系统里没有中文字体，也没有设置字体地址";
      log.info("no system font and ACTIVITY_STATS_FONT_URL is empty, degrading");
      return undefined;
    }
    try {
      const data = await this.downloadFont(url);
      mkdirSync(dirname(cached), { recursive: true });
      // 先写临时文件再改名：写到一半退出时，不会留下半个字体被当成缓存
      writeFileSync(`${cached}.part`, data);
      renameSync(`${cached}.part`, cached);
      log.info("activity stats font downloaded and cached", {
        path: cached,
        bytes: data.byteLength,
      });
      return { path: cached, source: "download" };
    } catch (error) {
      this.fontProblem = `字体没下载成功：${messageOf(error)}`;
      log.warn("activity stats font download failed, degrading to text stats", {
        url,
        error: messageOf(error),
      });
      return undefined;
    }
  }

  /** 默认地址按「下载镜像」挑线路；自己填的地址只从那里下，不看镜像。 */
  private downloadFont(url: string): Promise<Uint8Array> {
    return url === DEFAULT_ACTIVITY_STATS_FONT_URL ||
      url === LEGACY_ACTIVITY_STATS_FONT_URL
      ? this.downloadDefaultFont()
      : this.downloadCustomFont(url);
  }

  private async downloadDefaultFont(): Promise<Uint8Array> {
    const mirror = valueOf(this.downloadMirror);
    // 直连用不到清单，不用去取
    const list =
      mirror === "direct" ? this.lineLists.current() : await this.lineLists.refresh();
    const lines = chooseLines(
      linesFor(list, { github: DEFAULT_ACTIVITY_STATS_FONT_URL }),
      "github",
      mirror,
    );
    return downloadFromLines(lines, this.fontFile, list.probe, {
      fetchImpl: this.fetchImpl,
    });
  }

  private async downloadCustomFont(url: string): Promise<Uint8Array> {
    const response = await this.fetchImpl(url, {
      signal: AbortSignal.timeout(STATS_FONT_DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`font download failed: HTTP ${response.status}`);
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) {
      throw new Error("font download returned empty body");
    }
    return new Uint8Array(buffer);
  }
}

// ---------------------------------------------------------------------------
// 排版（纯函数，测试可注入 canvas 断言）
// ---------------------------------------------------------------------------
