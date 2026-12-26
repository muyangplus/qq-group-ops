/** `X.Y.Z` 比大小；有一边不是这个写法就是 `undefined`。 */
export function compareVersions(left: string, right: string): number | undefined {
  const [a, b] = [left, right].map((text) =>
    /^\d+\.\d+\.\d+$/u.test(text) ? text.split(".").map(Number) : undefined,
  );
  if (!a || !b) {
    return undefined;
  }
  return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
}
