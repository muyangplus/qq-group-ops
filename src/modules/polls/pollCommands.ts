import {
  cardFromText,
  normalize,
  type CommandResult,
} from "../../bot/commandKit.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import { PermissionLevel } from "../../kernel/enums.js";
import type { PollsContext } from "./context.js";
import { parsePollDraft, type Poll } from "./poll.js";
import { pollListCard, pollResultCard } from "./pollCards.js";
import { MAX_OPEN_POLLS_PER_GROUP, type PollService } from "./pollService.js";

export const VOTE_USAGE = [
  "用法（本群群管理员）：",
  "  /vote new 题目 | 选项一 | 选项二          发起投票，默认 24 小时后截止",
  "  /vote new 题目 | 选项一 | 选项二 | 截止 2小时   自己定多久后截止",
  "  /vote                                本群的投票",
  "  /vote show <#编号>                     看票数",
  "  /vote end <#编号>                      提前结束并公布结果",
  "  /vote <群号|#群短码> <动作> …            私信里指定群（只管一个群时可省略）",
].join("\n");

type PollAction = "list" | "new" | "show" | "end";

const ACTIONS: ReadonlyMap<string, PollAction> = new Map([
  ["", "list"],
  ["list", "list"],
  ["列表", "list"],
  ["new", "new"],
  ["add", "new"],
  ["发起", "new"],
  ["新建", "new"],
  ["show", "show"],
  ["结果", "show"],
  ["查看", "show"],
  ["end", "end"],
  ["结束", "end"],
]);

const failure = (text: string): CommandResult => ({ ok: false, text });

interface PollRequest {
  readonly service: PollService;
  readonly groupId: string;
  /** 指令是不是在这个群里发的（私信里也能管）。 */
  readonly inGroup: boolean;
  readonly userId: string;
}

/** `/vote`：发起、查看、结束群投票；只有本群群管理员能用，投票本身靠点按钮。 */
export async function handleVote(
  ctx: PollsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const service = ctx.polls;
  if (!service) {
    return failure("群投票未启用。");
  }
  let args = parts.slice(1);
  let target = groupId;
  if (groupId === undefined) {
    const startsWithAction = args.length > 0 && ACTIONS.has(normalize(args[0]));
    const named = startsWithAction
      ? undefined
      : ctx.helpers.resolveTargetGroupId(undefined, args[0]);
    if (named !== undefined) {
      target = named;
      args = args.slice(1);
    } else {
      const scope = resolveGroupScope(ctx.helpers, {
        groupId,
        userId,
        args: startsWithAction ? [] : args,
        level: PermissionLevel.GroupAdmin,
        title: "群投票",
        command: "/vote",
        intro: () =>
          startsWithAction
            ? "你管理多个群，请把群号写在动作前面，或先选群："
            : "请选择要管理投票的群：",
      });
      if (scope.kind === "card") {
        return { ...scope.card, ok: !startsWithAction };
      }
      target = scope.kind === "group" ? scope.groupId : undefined;
    }
  }
  if (target === undefined) {
    return failure(`请在群里使用，或在私信里写明群号。\n\n${VOTE_USAGE}`);
  }
  if (!ctx.permissions.meetsInGroup(userId, target, PermissionLevel.GroupAdmin)) {
    return failure("权限不足：群投票由本群群管理员发起和管理。");
  }
  return run(
    { service, groupId: target, inGroup: groupId !== undefined, userId },
    args,
  );
}

function run(
  request: PollRequest,
  args: readonly string[],
): CommandResult | Promise<CommandResult> {
  const [word, ...rest] = args;
  switch (ACTIONS.get(normalize(word))) {
    case "list":
      return listPolls(request);
    case "new":
      return startPoll(request, rest.join(" "));
    case "show":
      return withPoll(request, rest[0], (poll) => {
        const card = pollResultCard(
          poll,
          request.service.tally(poll),
          request.service.isOpen(poll),
        );
        return { ok: true, text: card.text, rich: card };
      });
    case "end":
      return withPoll(request, rest[0], (poll) => endPoll(request, poll));
    default:
      return failure(VOTE_USAGE);
  }
}

function listPolls({ service, groupId }: PollRequest): CommandResult {
  return pollListCard(
    service
      .list(groupId)
      .slice(0, MAX_OPEN_POLLS_PER_GROUP)
      .map((poll) => ({
        poll,
        open: service.isOpen(poll),
        total: service.tally(poll).total,
      })),
    VOTE_USAGE,
  );
}

async function startPoll(
  { service, groupId, inGroup, userId }: PollRequest,
  text: string,
): Promise<CommandResult> {
  const parsed = parsePollDraft(text);
  if (!parsed.ok) {
    return failure(`${parsed.error}\n\n${VOTE_USAGE}`);
  }
  const started = await service.start(groupId, parsed.draft, userId);
  if (!started.ok) {
    return failure(started.error);
  }
  const { poll, unconfirmed } = started;
  if (unconfirmed) {
    return failure(
      `没等到 QQ 的回应，不确定投票卡发出去没有。群里能看到就不用管；看不到请发 /vote end #${poll.code} 后重新发起。`,
    );
  }
  const card = cardFromText("群投票", `投票已发到群里，编号 #${poll.code}。`);
  // 群里已经有投票卡了，不再多回一条
  return inGroup ? { ...card, silent: true } : card;
}

function withPoll(
  { service, groupId }: PollRequest,
  code: string | undefined,
  action: (poll: Poll) => CommandResult | Promise<CommandResult>,
): CommandResult | Promise<CommandResult> {
  const poll = service.find(code);
  return poll?.groupId === groupId
    ? action(poll)
    : failure("本群没有这个编号的投票，发 /vote 查看列表。");
}

/** 结束并公布：在群里操作时结果卡就是回复，在私信里操作时另外发到群里。 */
export async function endPoll(
  { service, inGroup, userId }: Omit<PollRequest, "groupId">,
  poll: Poll,
): Promise<CommandResult> {
  const ended = service.end(poll, userId);
  if (!ended) {
    return failure("这个投票已经结束了。");
  }
  if (!inGroup) {
    const sent = await service.announceResult(ended);
    if (!sent.ok) {
      return failure(`投票已结束，但结果没能发到群里：${sent.detail}`);
    }
  }
  const card = pollResultCard(ended, service.tally(ended), false);
  return { ok: true, text: card.text, rich: card };
}
