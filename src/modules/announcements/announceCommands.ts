import { PermissionLevel } from "../../kernel/enums.js";
import { resolveGroupScope } from "../../bot/groupScope.js";
import {
  type CommandResult,
  normalize,
  TOGGLE_OFF,
  TOGGLE_ON,
} from "../../bot/commandKit.js";
import { listCard, previewCard, type AnnounceDeps } from "./announceCards.js";
import { toPatch } from "./announcePatch.js";
import { ANNOUNCE_USAGE } from "./announceUsage.js";
import type { AnnouncementsContext } from "./context.js";
import type { ScheduledAnnouncement } from "./scheduledAnnouncements.js";

/**
 * `/announce` 领域模块：机器人**定时发言**（本群群管理员 130 各自配本群）。
 *
 * 口径（用户 2026-10-03 选定，见 TODO §5「已发版」与 ADR-0062）：
 * - **默认关闭**：新建的任务是停用状态，`/announce on <编号>` 之后才会发；
 * - 时间表是**标准 cron 5 段**（本地时区），`add` 里按位置收 5 段，`set` 里写成 `cron=…`；
 * - 消息形态：`text`（纯文本通道，能 @ 人）/ `card`（Markdown 卡片）；
 *   引用块、按钮、引用回复都只在卡片形态下可用；
 * - 触发幂等：同一任务同一分钟只发一次，重启不重发、错过的时间点不补发；
 * - 每次配置 / 查询都回**后五次执行时间**（确认 cron 写对没有）。
 *
 * 私信里把群写在动作前面：`/announce <群号|#群短码> on 1`；只管一个群时可以省略。
 *
 * 权限：本群 130；这里判一次，服务层不再判（后台写端点同样在 HTTP 层判本群 130）。
 */
export async function handleAnnounce(
  ctx: AnnouncementsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const target = locateGroup(ctx, groupId, userId, parts);
  if (target.kind === "card") {
    return target.card;
  }
  return runAnnounce(ctx, target, userId);
}

/** 目标群 + 去掉群参数之后的指令。 */
interface AnnounceTarget {
  readonly kind: "target";
  readonly groupId: string | undefined;
  readonly parts: readonly string[];
  /** 卡片按钮用的指令前缀（私信里要带上群，否则点了找不到群）。 */
  readonly command: string;
}

function locateGroup(
  ctx: AnnouncementsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): AnnounceTarget | { readonly kind: "card"; readonly card: CommandResult } {
  if (groupId !== undefined || !ctx.scheduledAnnouncements) {
    return { kind: "target", groupId, parts, command: "/announce" };
  }
  const inPrivate = (
    target: string | undefined,
    rest: readonly string[],
  ): AnnounceTarget => ({
    kind: "target",
    groupId: target,
    parts: rest,
    command: target
      ? `/announce ${ctx.helpers.displayGroup(target)}`
      : "/announce",
  });
  const [name = "announce", first, ...rest] = parts;
  const startsWithAction = isAction(normalize(first));
  const named = startsWithAction
    ? undefined
    : ctx.helpers.resolveTargetGroupId(undefined, first);
  if (named) {
    return inPrivate(named, [name, ...rest]);
  }
  const scope = resolveGroupScope(ctx.helpers, {
    groupId,
    userId,
    // 带动作但没写群：参数留着，只用来判断是哪个群
    args: startsWithAction ? [] : parts.slice(1),
    level: PermissionLevel.GroupAdmin,
    title: "定时发言",
    command: "/announce",
    intro: () =>
      startsWithAction
        ? "你管理多个群，请先选群，或把群号写在动作前面："
        : "请选择要配置定时发言的群：",
  });
  if (scope.kind === "card") {
    return { kind: "card", card: { ...scope.card, ok: !startsWithAction } };
  }
  return inPrivate(scope.kind === "group" ? scope.groupId : undefined, parts);
}

async function runAnnounce(
  ctx: AnnouncementsContext,
  { groupId, parts, command }: AnnounceTarget,
  userId: string,
): Promise<CommandResult> {
  const access = authorize(ctx, groupId, userId, command);
  if (!access.ok) {
    return access.result;
  }
  const { request } = access;
  const action = normalize(parts[1]);
  if (LIST_WORDS.has(action)) {
    return listCard(request, request.groupId);
  }
  if (ADD_WORDS.has(action)) {
    return addTask(request, parts);
  }
  const handler = taskAction(action);
  if (!handler) {
    return failure(ANNOUNCE_USAGE);
  }
  const found = findTask(request, parts[2]);
  return found.ok ? handler(request, found, parts) : found.result;
}

const LIST_WORDS = new Set(["", "list", "列表"]);
const ADD_WORDS = new Set(["add", "新增", "新建"]);

/** 是不是动作词（空串不算）：私信里用来区分「先写群」还是「先写动作」。 */
function isAction(word: string): boolean {
  return (
    word !== "" &&
    (LIST_WORDS.has(word) ||
      ADD_WORDS.has(word) ||
      taskAction(word) !== undefined)
  );
}

/** 一次已通过校验的 `/announce`：服务可用、在群里、发起人是本群群管理员。 */
interface AnnounceRequest extends AnnounceDeps {
  readonly groupId: string;
  readonly userId: string;
}

/** `<编号>` 指到的任务。 */
interface NumberedTask {
  readonly task: ScheduledAnnouncement;
  readonly index: number;
}

/** 针对某一条任务的动作（编号已经解析好）。 */
type TaskAction = (
  request: AnnounceRequest,
  target: NumberedTask,
  parts: readonly string[],
) => CommandResult | Promise<CommandResult>;

type Rejected = { ok: false; result: CommandResult };

const failure = (text: string): CommandResult => ({ ok: false, text });
const reject = (text: string): Rejected => ({ ok: false, result: failure(text) });

function authorize(
  ctx: AnnouncementsContext,
  groupId: string | undefined,
  userId: string,
  command: string,
): { ok: true; request: AnnounceRequest } | Rejected {
  const service = ctx.scheduledAnnouncements;
  if (!service) {
    return reject("定时发言未启用（服务没装配）。");
  }
  if (!groupId) {
    return reject(
      "定时发言是**分群**的功能：请在目标群里发送 /announce，私信里写成 /announce <群号|#群短码>（或去管理后台「定时发言」页配）。",
    );
  }
  if (!ctx.permissions.meetsInGroup(userId, groupId, PermissionLevel.GroupAdmin)) {
    return reject("权限不足：定时发言由本群群管理员配置。");
  }
  return {
    ok: true,
    request: {
      service,
      groupId,
      userId,
      globalEnabled: ctx.platform?.get("scheduledAnnounceEnabled") ?? true,
      command,
      displayGroup: (id) => ctx.helpers.displayGroup(id),
    },
  };
}

/** 解析 `<编号>`（列表里的 1-based 序号，够了；也让手输更短）。 */
function findTask(
  { service, groupId }: AnnounceRequest,
  raw: string | undefined,
): ({ ok: true } & NumberedTask) | Rejected {
  const tasks = service.list(groupId);
  const index = Number.parseInt((raw ?? "").trim(), 10);
  const task = tasks[index - 1];
  if (task) {
    return { ok: true, task, index };
  }
  return reject(
    tasks.length === 0
      ? `本群还没有定时发言。\n\n${ANNOUNCE_USAGE}`
      : `编号要填 1–${tasks.length}（用 /announce 看列表）。`,
  );
}

function taskAction(action: string): TaskAction | undefined {
  if (TOGGLE_ON.has(action)) {
    return (request, target) => toggleTask(request, target, true);
  }
  if (TOGGLE_OFF.has(action)) {
    return (request, target) => toggleTask(request, target, false);
  }
  switch (action) {
    case "set":
    case "设置":
    case "改":
      return setField;
    case "show":
    case "查看":
    case "预览":
      return (request, { task, index }) => previewCard(request, task, index);
    case "send":
    case "试发":
    case "立即发送":
      return sendTask;
    case "del":
    case "delete":
    case "删除":
      return removeTask;
    default:
      return undefined;
  }
}

function addTask(
  request: AnnounceRequest,
  parts: readonly string[],
): CommandResult {
  const { service, groupId, userId } = request;
  // cron 固定占 5 段，正文是剩下的全部（正文里可以有空格）
  const cron = parts.slice(2, 7).join(" ");
  const text = parts.slice(7).join(" ").trim();
  if (cron.trim().length === 0 && text.length === 0) {
    return failure(ANNOUNCE_USAGE);
  }
  // 校验顺序交给服务层：cron 先看，再看正文 —— 两者都错时先报 cron
  const created = service.create({
    groupId,
    cron,
    content: { mode: "text", text },
    actorId: userId,
  });
  if (!created.ok) {
    return failure(`${created.error}\n\n${ANNOUNCE_USAGE}`);
  }
  const { announcement } = created;
  const position = service
    .list(groupId)
    .findIndex((item) => item.id === announcement.id);
  return previewCard(request, announcement, position + 1);
}

/** `set <编号> 字段=值`（值里可以有空格）。 */
function setField(
  request: AnnounceRequest,
  { task, index }: NumberedTask,
  parts: readonly string[],
): CommandResult {
  const raw = parts.slice(3).join(" ");
  const separator = raw.indexOf("=");
  if (separator < 0) {
    return failure(`要写成 字段=值。\n\n${ANNOUNCE_USAGE}`);
  }
  const field = raw.slice(0, separator).trim().toLowerCase();
  const patch = toPatch(field, raw.slice(separator + 1).trim(), task);
  if (!patch.ok) {
    return failure(patch.error);
  }
  const updated = request.service.update(task.id, patch.patch, request.userId);
  return updated.ok
    ? previewCard(request, updated.announcement, index)
    : failure(updated.error);
}

function toggleTask(
  request: AnnounceRequest,
  { task, index }: NumberedTask,
  enabled: boolean,
): CommandResult {
  const result = request.service.setEnabled(task.id, enabled, request.userId);
  if (!result.ok) {
    return failure(result.error);
  }
  if (!result.changed) {
    return {
      ok: true,
      text: `#${index} 本来就是${enabled ? "启用" : "停用"}状态。`,
    };
  }
  return previewCard(request, result.announcement, index);
}

async function sendTask(
  { service, userId }: AnnounceRequest,
  { task, index }: NumberedTask,
): Promise<CommandResult> {
  const result = await service.sendNow(task.id, userId);
  return result.ok
    ? {
        ok: true,
        text: `已立即发一条（#${index}）。这是真实发送，同样计入每小时上限。${
          task.content.mentionAll ? "试发不会 @全体，到点才会。" : ""
        }`,
      }
    : failure(`${result.detail}\n\n${ANNOUNCE_USAGE}`);
}

function removeTask(
  { service, userId }: AnnounceRequest,
  { task, index }: NumberedTask,
): CommandResult {
  const removed = service.remove(task.id, userId);
  return removed.ok
    ? {
        ok: true,
        text: `已删除定时发言 #${index}（\`${removed.announcement.cron}\`）。`,
      }
    : failure(removed.error);
}
