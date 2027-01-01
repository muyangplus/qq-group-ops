import type {
  CallbackDecision,
  CallbackDefinition,
  CallbackRequest,
} from "../../bot/botModule.js";
import { cardFromText } from "../../bot/commandKit.js";
import { PermissionLevel } from "../../kernel/enums.js";
import type { PollsContext } from "./context.js";
import { POLL_NAMESPACE, pollResultCard } from "./pollCards.js";
import { endPoll } from "./pollCommands.js";
import type { PollService, VoteOutcome } from "./pollService.js";

/** 投票结果 → 点击回应码（客户端按它提示点击的人，群里不发消息）。 */
const VOTE_CODES: Readonly<Record<VoteOutcome, CallbackDecision["code"]>> = {
  voted: 0,
  changed: 0,
  same: 3,
  closed: 1,
};

/**
 * 投票按钮（`cb:poll:vote|result|end:<编号>[:<选项>]`）。
 *
 * 投票只用回应码答复：平台改不了已发的卡片，一人一条回执会刷屏。
 */
export async function decidePollCallback(
  ctx: PollsContext,
  request: Pick<CallbackRequest, "action" | "args" | "groupId" | "userId">,
): Promise<CallbackDecision> {
  const { action, args, groupId, userId } = request;
  const service = ctx.polls;
  const poll = service?.find(args[0]);
  if (!service || !poll) {
    return { code: 1 };
  }
  // 按钮数据可以伪造：群里只认本群的投票；私信里只有管理员能看和结束
  const inGroup = groupId !== undefined;
  if (inGroup && groupId !== poll.groupId) {
    return { code: 1 };
  }
  const isAdmin = ctx.permissions.meetsInGroup(
    userId,
    poll.groupId,
    PermissionLevel.GroupAdmin,
  );
  switch (action) {
    case "vote":
      return inGroup
        ? { code: VOTE_CODES[service.vote(poll, userId, optionOf(args[1]))] }
        : { code: 4 };
    case "result":
      if (!inGroup && !isAdmin) {
        return { code: 4 };
      }
      if (inGroup && !service.claimResultCard(poll)) {
        return { code: 2 };
      }
      return { code: 0, card: resultCard(service, poll) };
    case "end": {
      if (!isAdmin) {
        return { code: 5 };
      }
      const result = await endPoll({ service, inGroup, userId }, poll);
      return {
        code: result.ok ? 0 : 1,
        card: result.rich ?? cardFromText("群投票", result.text).rich,
      };
    }
    default:
      return { code: 1 };
  }
}

function resultCard(
  service: PollService,
  poll: Parameters<PollService["tally"]>[0],
): CallbackDecision["card"] {
  return pollResultCard(poll, service.tally(poll), service.isOpen(poll));
}

function optionOf(raw: string | undefined): number {
  return /^\d$/u.test(raw ?? "") ? Number(raw) : -1;
}

export const pollCallbacks = (ctx: PollsContext): CallbackDefinition[] => [
  {
    namespace: POLL_NAMESPACE,
    health: "poll",
    // 投票和看结果是成员点的，留着回调
    manualCommand: (action, [code = ""]) =>
      action === "end" ? `/vote end #${code}` : undefined,
    decide: (request) => decidePollCallback(ctx, request),
  },
];
