import type { IncomingMessage, SharedCard } from "../../kernel/models.js";
import { hostOf, isAllowedHost } from "../rules/linkHosts.js";
import { MARKUP } from "./keywordMatcher.js";

/**
 * 广告识别：外部链接、群号、分享卡片。只看文字和卡片字段，不识别图片。
 *
 * 结果分「确定」和「疑似」：疑似的只写审计转人工，不处罚。
 */

export interface AdRules {
  readonly blockLinks: boolean;
  readonly blockGroupNumbers: boolean;
  readonly blockCards: boolean;
  readonly allowedHosts: readonly string[];
}

export interface AdFinding {
  /** 群里也能显示的类别，不带具体内容。 */
  readonly kind: "外部链接" | "群号" | "分享卡片";
  /** 给审核员看的补充（域名 / 卡片类型）。 */
  readonly detail: string;
  readonly suspect: boolean;
}

/**
 * 带协议的网址；域名只认 ASCII，后面直接跟汉字或标点（`https://a.cn,`、`(https://a.cn)`）时不会算进去。
 *
 * `@` 之前是账号，真正打开的是 `@` 后面的域名，所以要一起取出来。
 */
const SCHEME_URL =
  /https?:\/\/(?:[\x21\x22\x24-\x2e\x30-\x3e\x40-\x5b\x5d-\x7e]*@)?[a-z0-9.\-_%]*(?::\d+)?(?:[/?#\\][\x21-\x7e]*)?/giu;
/** 汉字域名：解析不可靠，交给人看。 */
const NON_ASCII_URL = /https?:\/\/[^\x00-\x7f]/iu;
/** 没写协议的域名；邮箱的前半段（`li.wang@a.cn`）和后半段都不算。 */
const BARE_DOMAIN =
  /(?<![\w@.\-/])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+([a-z]{2,}))(?![\w-]|\.[a-z0-9]|@[a-z0-9-]+\.[a-z])(:\d+)?(\/[\x21-\x7e]*)?/giu;
/** 不写协议也算网址的后缀；`md`、`js`、`py` 这类更像文件名，不收。 */
const COMMON_TLDS: ReadonlySet<string> = new Set(
  "com cn org top xyz vip cc club shop site online info win icu fun ltd link live store wang ink biz pro mobi asia hk tw".split(" "),
);
/** 也常出现在产品名里（`ASP.NET`、`Socket.IO`）：光秃秃的只算疑似。 */
const AMBIGUOUS_TLDS: ReadonlySet<string> = new Set("net io me ai app so tv co dev".split(" "));

/** QQ 的加群邀请链接：按「群号」管，放行 `qq.com` 不会连它一起放行。 */
const GROUP_INVITE_HOSTS: ReadonlySet<string> = new Set(["qm.qq.com", "jq.qq.com"]);

const GROUP_WORD = String.raw`(?:q\s*q\s*群|[q扣企鹅]+群|群\s*号码?|群聊号|加\s*群|进\s*群|入\s*群|群\s*[:：])`;
/** 5 位和 11 位不算：前者太短，后者多半是学号或手机号。 */
const NUMBER = String.raw`(?<!\d)(\d{6,10})(?!\d)`;
const GROUP_THEN_NUMBER = new RegExp(`${GROUP_WORD}([^\\d\\n]{0,10})${NUMBER}`, "giu");
const NUMBER_THEN_GROUP = new RegExp(`${NUMBER}([^\\d\\n]{0,4})(?:加\\s*群|进\\s*群|入\\s*群)`, "giu");
/** 谐音写法：可能是广告，也可能是别的意思。 */
const DISGUISED_GROUP = new RegExp(`[裙峮羣]([^\\d\\n]{0,4})${NUMBER}`, "giu");
/** 群字和数字之间出现这些词，说明数字不是群号。 */
const OTHER_NUMBER = /学号|工号|编号|单号|电话|手机|密码|口令|验证|会议|房间|日期|时间|人/u;

/** 这几类卡片不是分享内容。 */
const HARMLESS_CARDS: ReadonlySet<string> = new Set(["map", "picture", "music_together"]);
/** 这几类明确是分享；`feed` 也包括群相册，要看链接。 */
const CARD_NAMES: Readonly<Record<string, string>> = {
  tuwen: "图文链接",
  miniapp: "小程序",
  contact_card: "名片",
  video_share: "视频",
};

/** @param isKnownGroup 是不是机器人自己管的群：在群里说本群群号不算广告。 */
export function detectAds(
  { content, cards = [], forwardedTexts = [] }: IncomingMessage,
  rules: AdRules,
  isKnownGroup: (groupNumber: string) => boolean = () => false,
): AdFinding[] {
  const findings: AdFinding[] = [];
  for (const raw of [content, ...forwardedTexts]) {
    const text = raw.replace(MARKUP, " ");
    findings.push(...findLinks(text, rules));
    if (rules.blockGroupNumbers) {
      findings.push(...findGroupNumbers(text, isKnownGroup));
    }
  }
  if (rules.blockCards) {
    findings.push(...cards.flatMap((card) => judgeCard(card, rules.allowedHosts)));
  }
  const certain = findings.filter((finding) => !finding.suspect);
  return certain.length > 0 ? certain : findings;
}

function findLinks(text: string, rules: AdRules): AdFinding[] {
  const findings: AdFinding[] = [];
  const add = (host: string | undefined, suspect = false): void => {
    if (host === undefined) {
      return;
    }
    if (GROUP_INVITE_HOSTS.has(host)) {
      if (rules.blockGroupNumbers && !rules.allowedHosts.includes(host)) {
        findings.push({ kind: "群号", detail: "加群链接", suspect: false });
        return;
      }
    }
    if (rules.blockLinks && !isAllowedHost(host, rules.allowedHosts)) {
      findings.push({ kind: "外部链接", detail: host, suspect });
    }
  };
  for (const [url] of text.matchAll(SCHEME_URL)) {
    add(hostOf(url));
  }
  if (rules.blockLinks && NON_ASCII_URL.test(text)) {
    findings.push({ kind: "外部链接", detail: "汉字域名", suspect: true });
  }
  for (const match of text.replace(SCHEME_URL, " ").matchAll(BARE_DOMAIN)) {
    const [, domain = "", suffix = "", , path] = match;
    const tld = suffix.toLowerCase();
    const explicit = path !== undefined || /^www\./iu.test(domain);
    if (COMMON_TLDS.has(tld)) {
      add(hostOf(domain));
    } else if (AMBIGUOUS_TLDS.has(tld)) {
      add(hostOf(domain), !explicit);
    }
  }
  return findings;
}

function findGroupNumbers(
  text: string,
  isKnownGroup: (groupNumber: string) => boolean,
): AdFinding[] {
  const scan = (pattern: RegExp, number: 1 | 2, suspect: boolean): AdFinding[] =>
    [...text.matchAll(pattern)].flatMap((match) => {
      const digits = match[number] ?? "";
      const between = match[number === 1 ? 2 : 1] ?? "";
      return OTHER_NUMBER.test(between) || isKnownGroup(digits)
        ? []
        : [{ kind: "群号", detail: "", suspect: suspect || looksLikeDate(digits) }];
    });
  return [
    ...scan(GROUP_THEN_NUMBER, 2, false),
    ...scan(NUMBER_THEN_GROUP, 1, false),
    ...scan(DISGUISED_GROUP, 2, true),
  ];
}

/** `20261222` 这样的 8 位日期。 */
function looksLikeDate(digits: string): boolean {
  return /^20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/u.test(digits);
}

function judgeCard(
  { type, url }: SharedCard,
  allowedHosts: readonly string[],
): AdFinding[] {
  if (HARMLESS_CARDS.has(type)) {
    return [];
  }
  const host = url === undefined ? undefined : hostOf(url);
  if (host !== undefined && isAllowedHost(host, allowedHosts)) {
    return [];
  }
  const name = CARD_NAMES[type];
  // 群相册、频道帖子也是 feed：只有明确跳到 QQ 以外才算
  const external = host !== undefined && !isAllowedHost(host, ["qq.com"]);
  return [
    {
      kind: "分享卡片",
      detail: [name ?? (type === "feed" ? "图文卡片" : type), host]
        .filter(Boolean)
        .join(" "),
      suspect: name === undefined && !(type === "feed" && external),
    },
  ];
}
