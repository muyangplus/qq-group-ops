/** 网址里的域名：放行名单的写入与链接判断共用一套解析。 */

/** 取出网址的域名（小写、不带端口）；不是 http(s) 网址时返回 `undefined`。 */
export function hostOf(url: string): string | undefined {
  try {
    const { protocol, hostname } = new URL(
      /^[a-z][a-z0-9+.-]*:/iu.test(url) && !/^[^/]+:\d+(?:\/|$)/u.test(url)
        ? url
        : `https://${url}`,
    );
    return /^https?:$/u.test(protocol) && hostname.includes(".")
      ? hostname.replace(/[.-]+$/u, "")
      : undefined;
  } catch {
    return undefined;
  }
}

/** 放行名单里的一项：可以粘贴整个网址，只留域名，去掉 `www.`。 */
export function normalizeAllowedHost(input: string): string {
  const host = hostOf(input.trim().replace(/^\*\./u, ""));
  if (host === undefined) {
    throw new Error(`不是有效的网址：${input}`);
  }
  return host.replace(/^www\./u, "");
}

/** 域名本身或它的子域名在名单里。 */
export function isAllowedHost(host: string, allowed: readonly string[]): boolean {
  return allowed.some((item) => host === item || host.endsWith(`.${item}`));
}
