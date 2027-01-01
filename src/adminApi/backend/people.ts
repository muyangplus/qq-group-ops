import type {
  AdminApiJoinReaders,
  AdminApiPeopleAccess,
  AdminApiPeopleReaders,
  AdminApiPersonMatch,
  AdminApiSanctionsReaders,
} from "../contract/index.js";
import type { AdminApiEntityRef } from "../entityRef.js";
import { notFound } from "../errors.js";
import { auditRecordOf } from "./audit.js";
import { blacklistItemOf } from "./blacklist.js";
import type { AdminApiBackendContext } from "./context.js";

/** 一次最多给多少个人：再多就该把条件写细。 */
const MATCH_LIMIT = 20;
/** 个人页里带多少条操作记录。 */
const AUDIT_LIMIT = 20;

/** 查人时复用其他业务域的换算。 */
type PeopleSources = Pick<AdminApiJoinReaders, "pending"> &
  Pick<AdminApiSanctionsReaders, "punishments" | "appeals">;

/**
 * 查人：把一个人散在各处的记录（申请、处罚、申诉、黑名单、审计）凑到一起。
 *
 * 只从**看的人够得着的群**里找，连「有没有这个人」也只按这些群的记录回答。
 */
export function createPeopleBackend(
  ctx: AdminApiBackendContext,
  sources: PeopleSources,
): AdminApiPeopleReaders {
  const { deps, entities } = ctx;

  const visibleRecords = (access: AdminApiPeopleAccess) => {
    const inGroup = (record: { groupId: string }): boolean =>
      access.canSee(record.groupId);
    return {
      pending: deps.joinAudit.listPending().filter(inGroup),
      punishments: (deps.punishments?.listAll() ?? []).filter(inGroup),
      appeals: (deps.appeals?.listAll() ?? []).filter(inGroup),
      blacklist: (deps.blacklist?.all() ?? []).filter((entry) =>
        entry.scope === "global" ? access.platform : inGroup(entry),
      ),
      audit: deps.auditLog.all().filter(inGroup),
    };
  };

  return {
    people: async (query, access) => {
      const records = visibleRecords(access);
      const found = new Map<string, Omit<AdminApiPersonMatch, "user" | "lastAt"> & { at: number }>();
      const touch = (userId: string, at: Date) => {
        let person = found.get(userId);
        if (person === undefined) {
          person = {
            userId,
            pending: 0,
            punishments: 0,
            activePunishments: 0,
            appeals: 0,
            blacklisted: false,
            at: 0,
          };
          found.set(userId, person);
        }
        person.at = Math.max(person.at, at.getTime());
        return person;
      };
      for (const record of records.pending) {
        touch(record.userId, record.createdAt).pending += 1;
      }
      for (const record of records.punishments) {
        const person = touch(record.userId, record.createdAt);
        person.punishments += 1;
        person.activePunishments += record.status === "active" ? 1 : 0;
      }
      for (const record of records.appeals) {
        touch(record.userId, record.createdAt).appeals += 1;
      }
      for (const record of records.blacklist) {
        touch(record.userId, record.createdAt).blacklisted = true;
      }
      for (const record of records.audit) {
        if (record.targetUserId) {
          touch(record.targetUserId, record.createdAt);
        }
      }

      const wanted = normalize(query);
      return [...found.values()]
        .map((person) => {
          const user = entities.user(person.userId);
          return { person, user, rank: matchRank(user, wanted) };
        })
        .filter((match) => match.rank > 0)
        .sort((a, b) => b.rank - a.rank || b.person.at - a.person.at)
        .slice(0, MATCH_LIMIT)
        .map(({ person: { at, ...person }, user }) => ({
          ...person,
          user,
          lastAt: new Date(at).toISOString(),
        }));
    },

    person: async (userId, access) => {
      const isVisible = (item: { groupId: string }): boolean =>
        access.canSee(item.groupId);
      const isTheirs = (item: { userId: string }): boolean => item.userId === userId;
      const [pending, punishments, appeals] = await Promise.all([
        sources.pending(),
        deps.punishments ? (sources.punishments?.({ userId }) ?? []) : [],
        deps.appeals ? sources.appeals?.({ userId }) : undefined,
      ]);
      const records = visibleRecords(access);
      const audit = records.audit
        .filter((record) => record.targetUserId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const found = {
        pending: pending.filter(isTheirs).filter(isVisible),
        punishments: punishments.filter(isVisible),
        appeals: (appeals?.items ?? []).filter(isVisible),
        blacklist: records.blacklist
          .filter(isTheirs)
          .map((entry) => blacklistItemOf(entry, entities)),
      };
      // 看不到任何记录时连号码和昵称也不给：不能拿别群的 id 来换身份
      if (audit.length === 0 && Object.values(found).every((items) => items.length === 0)) {
        throw notFound("未找到该成员的记录，或记录所在的群无查看权限。");
      }
      return {
        userId,
        user: entities.user(userId),
        ...found,
        globalBlacklistVisible: access.platform,
        audit: audit
          .slice(0, AUDIT_LIMIT)
          .map((record) => auditRecordOf(record, entities)),
        auditTotal: audit.length,
      };
    },
  };
}

/** 忽略大小写、首尾空格和短码前面的 `#`。 */
function normalize(text: string): string {
  return text.trim().replace(/^#/u, "").toLowerCase();
}

/** 命中程度：2 = 号码 / 短码 / 昵称 / 完整 id 完全一样，1 = 号码或昵称里包含，0 = 不是。 */
function matchRank(user: AdminApiEntityRef, wanted: string): 0 | 1 | 2 {
  if (wanted === "") {
    return 0;
  }
  const names = [user.externalId, user.nickname]
    .filter((name) => name !== undefined)
    .map(normalize);
  const codes = [user.officialId, user.shortCode ?? ""].map(normalize);
  if ([...names, ...codes].includes(wanted)) {
    return 2;
  }
  return names.some((name) => name.includes(wanted)) ? 1 : 0;
}
