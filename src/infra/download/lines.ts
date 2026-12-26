/**
 * 下载线路：读线路清单、列出能走的线路、按测速排先后（ADR-0113）。
 *
 * 全是纯函数，不联网。取清单见 `lineList.ts`，测速和下载见 `lineDownload.ts`。
 * 清单只决定**从哪下**；文件对不对由调用方自己的 SHA-256 判断，不能用清单或镜像给的。
 *
 * `scripts/update-download-lines.mjs` 用 Node 直接加载本文件：不要引用别的源文件。
 */

export interface LineMirror {
  id: string;
  name: string;
  /** 类型 → 地址写法，含一个 `{url}` 或 `{path}`。 */
  urls: Record<string, string>;
}

export interface LineSource {
  id: string;
  name: string;
  /** 类型 → 地址开头。 */
  bases: Record<string, string>;
  mirrors: LineMirror[];
}

export interface ProbeOptions {
  bytes: number;
  timeout_ms: number;
  ttl_hours: number;
  min_bytes_per_second: number;
  slow_seconds: number;
  rest_minutes: number;
}

export interface LineList {
  version: number;
  sources: LineSource[];
  probe: ProbeOptions;
}

export interface Line {
  /** 直连是来源代号，镜像是「来源/镜像」。 */
  id: string;
  name: string;
  url: string;
}

/** 清单最多这么长。 */
export const MAX_LIST_LENGTH = 64 * 1024;

const FRONT = String.raw`https://([^/?#@:]+)/([A-Za-z0-9._~%/-]{0,200}/)?`;
const BASE = new RegExp(`^${FRONT}$`, "u");
const MIRROR = new RegExp(String.raw`^${FRONT}(\{url\}|\{path\})$`, "u");
const HOST =
  /^(?=.{4,100}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/u;
const CODE = /^[a-z0-9][a-z0-9.-]{0,79}$/u;

/** 测速参数：[默认值, 最小, 最大]，超出范围的用默认值。 */
const PROBE_LIMITS: Record<keyof ProbeOptions, readonly [number, number, number]> = {
  bytes: [262144, 65536, 1048576],
  timeout_ms: [5000, 1000, 20000],
  ttl_hours: [24, 1, 168],
  min_bytes_per_second: [20480, 1024, 1048576],
  slow_seconds: [15, 5, 60],
  rest_minutes: [60, 5, 1440],
};

/** 是不是一个写法正确的线路代号（不管清单里有没有）。 */
export function isLineCode(value: unknown): value is string {
  return typeof value === "string" && CODE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nameOf(value: unknown, fallback: string): string {
  return String(value || fallback).slice(0, 40);
}

/** `{类型: 地址}` 里写得对的那些：https、正经域名，不带账号、端口、参数。 */
function validAddresses(value: unknown, shape: RegExp): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => {
      const url = entry[1];
      const host = typeof url === "string" ? shape.exec(url)?.[1] : undefined;
      return host !== undefined && HOST.test(host);
    }),
  );
}

function readMirrors(value: unknown, bases: Record<string, string>): LineMirror[] {
  const mirrors: LineMirror[] = [];
  const seen = new Set(["auto", "direct"]);
  for (const mirror of Array.isArray(value) ? value : []) {
    if (!isRecord(mirror) || !isLineCode(mirror.id) || seen.has(mirror.id)) {
      continue;
    }
    const urls = Object.fromEntries(
      Object.entries(validAddresses(mirror.urls, MIRROR)).filter(([kind]) =>
        Object.hasOwn(bases, kind),
      ),
    );
    if (Object.keys(urls).length > 0) {
      seen.add(mirror.id);
      mirrors.push({ id: mirror.id, name: nameOf(mirror.name, mirror.id), urls });
    }
  }
  return mirrors.slice(0, 20);
}

function readProbe(value: unknown): ProbeOptions {
  const told = isRecord(value) ? value : {};
  return Object.fromEntries(
    Object.entries(PROBE_LIMITS).map(([key, [usual, least, most]]) => {
      const given = told[key];
      const ok = Number.isInteger(given) && Number(given) >= least && Number(given) <= most;
      return [key, ok ? given : usual];
    }),
  ) as unknown as ProbeOptions;
}

/** 读一份清单；不认得就抛错。不认识的键跳过，写坏的镜像只跳过它自己。 */
export function readLineList(text: string): LineList {
  if (text.length > MAX_LIST_LENGTH) {
    throw new Error("线路清单太大");
  }
  const raw: unknown = JSON.parse(text);
  if (
    !isRecord(raw) ||
    raw.schema !== 1 ||
    !Number.isInteger(raw.version) ||
    !Array.isArray(raw.sources)
  ) {
    throw new Error("不认得这份线路清单");
  }
  const sources: LineSource[] = [];
  const seen = new Set(["auto"]);
  for (const source of raw.sources as unknown[]) {
    if (!isRecord(source) || !isLineCode(source.id) || seen.has(source.id)) {
      continue;
    }
    const bases = validAddresses(source.bases, BASE);
    if (Object.keys(bases).length === 0) {
      continue;
    }
    seen.add(source.id);
    sources.push({
      id: source.id,
      name: nameOf(source.name, source.id),
      bases,
      mirrors: readMirrors(source.mirrors, bases),
    });
  }
  return { version: Number(raw.version), sources, probe: readProbe(raw.probe) };
}

function tryRead(text: string | undefined): LineList | undefined {
  try {
    return text === undefined ? undefined : readLineList(text);
  } catch {
    return undefined;
  }
}

/** 用哪一份：刚取到的最先；取不到就在其余几份里挑版本大的。读不懂的跳过。 */
export function bestLineList(
  fetched: string | undefined,
  ...kept: readonly (string | undefined)[]
): LineList {
  const latest = tryRead(fetched);
  if (latest) {
    return latest;
  }
  const readable = kept.map(tryRead).filter((list) => list !== undefined);
  if (readable.length === 0) {
    throw new Error("没有能用的线路清单");
  }
  return readable.reduce((best, list) => (list.version > best.version ? list : best));
}

/** 原地址属于这个来源的哪种类型：对得上的里挑最长的。 */
function kindOf(source: LineSource, url: string): string | undefined {
  return Object.entries(source.bases)
    .filter(([, base]) => url.startsWith(base))
    .sort(([, left], [, right]) => right.length - left.length)[0]?.[0];
}

/**
 * 能走的线路，按清单里的先后。`urls` 是同一个文件在各来源的原地址。
 *
 * 原地址自己永远算一条；清单里没有的来源、对不上的地址只有它自己。
 */
export function linesFor(
  list: LineList,
  urls: Readonly<Record<string, string>>,
): Line[] {
  const listed = list.sources.filter((source) => Object.hasOwn(urls, source.id));
  const known = new Set(listed.map((source) => source.id));
  const unlisted = Object.keys(urls)
    .filter((id) => !known.has(id))
    .map((id): LineSource => ({ id, name: id, bases: {}, mirrors: [] }));
  return [...listed, ...unlisted].flatMap((source) => {
    const url = urls[source.id]!;
    const kind = kindOf(source, url);
    const mirrors = source.mirrors.flatMap((mirror): Line[] => {
      const shape = kind === undefined ? undefined : mirror.urls[kind];
      if (kind === undefined || shape === undefined) {
        return [];
      }
      const path = url.slice(source.bases[kind]!.length);
      return [
        {
          id: `${source.id}/${mirror.id}`,
          name: `${source.name}，${mirror.name}`,
          // 用函数替换：地址里的 `$` 不能被当成替换模式
          url: shape.replace("{path}", () => path).replace("{url}", () => url),
        },
      ];
    });
    return [{ id: source.id, name: source.name, url }, ...mirrors];
  });
}

/** 某个来源里支持这种类型的镜像（给设置页列选项）。 */
export function mirrorsFor(
  list: LineList,
  source: string,
  kind: string,
): Array<{ value: string; label: string }> {
  const found = list.sources.find(({ id }) => id === source);
  return (found?.mirrors ?? [])
    .filter((mirror) => Object.hasOwn(mirror.urls, kind))
    .map(({ id, name }) => ({ value: id, label: name }));
}

/**
 * 按设置留下能走的线路。`source` 是 auto 或来源代号；`mirror` 是 auto、direct 或镜像代号。
 *
 * 选定的那条不在了就抛错，让人改回自动，不替他换。
 */
export function chooseLines(
  lines: readonly Line[],
  source = "auto",
  mirror = "auto",
): Line[] {
  if (source === "" || source === "auto") {
    return [...lines];
  }
  let mine = lines.filter((line) => line.id.split("/")[0] === source);
  if (source !== "site" && mirror !== "" && mirror !== "auto") {
    const wanted = mirror === "direct" ? source : `${source}/${mirror}`;
    mine = mine.filter((line) => line.id === wanted);
  }
  if (mine.length === 0) {
    throw new Error("选的下载镜像现在用不了，请把「下载镜像」改回自动再试");
  }
  return mine;
}

/**
 * 按测速结果排先后（`speeds` 是每秒字节数，没测通的是 0）。
 *
 * 差不到两成算一样快，照清单先后；没测通的排最后，不丢掉。
 */
export function orderLines(
  lines: readonly Line[],
  speeds: Readonly<Record<string, number>>,
): Line[] {
  const speedOf = (line: Line): number => speeds[line.id] ?? 0;
  const left = lines.filter((line) => speedOf(line) > 0);
  const ordered: Line[] = [];
  while (left.length > 0) {
    const top = Math.max(...left.map(speedOf));
    const index = left.findIndex((line) => speedOf(line) >= top * 0.8);
    ordered.push(...left.splice(index, 1));
  }
  return [...ordered, ...lines.filter((line) => speedOf(line) <= 0)];
}
