import type { AdminTokenRepository } from "../../src/adminApi/adminTokenRepository.js";

/** 内存版登录令牌仓储：一次性、会过期（SQL 版由 test/adminTokenRepository.test.ts 覆盖）。 */
export function memoryTokens(ttlMs = 60_000): AdminTokenRepository {
  const rows = new Map<string, { userId: string; createdAt: Date; expiresAt: Date }>();
  let issued = 0;
  const active = (now = new Date()) =>
    [...rows.values()].filter((row) => row.expiresAt > now);
  return {
    async issue({ userId, now = new Date() }) {
      issued += 1;
      const token = `tok-${issued}`;
      const expiresAt = new Date(now.getTime() + ttlMs);
      rows.set(token, { userId, createdAt: now, expiresAt });
      return { token, expiresAt };
    },
    async redeem(token, now = new Date()) {
      const row = rows.get(token.trim());
      if (!row || row.expiresAt <= now) {
        return undefined;
      }
      rows.delete(token.trim());
      return row.userId;
    },
    async pruneExpired() {
      // 过期的在读取时已经排除
    },
    async countActive(now) {
      return active(now).length;
    },
    async listActive(now) {
      return active(now);
    },
    async revokeActiveForUser(userId) {
      const mine = [...rows].filter(([, row]) => row.userId === userId);
      for (const [token] of mine) {
        rows.delete(token);
      }
      return mine.length;
    },
  };
}
