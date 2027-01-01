import type { GroupLevel } from "../kernel/enums.js";
import { extractPageToken } from "./callbackData.js";
import type { CardButton } from "./cardTemplate.js";
import type { CommandHelpers } from "./commandHelpers.js";
import { cardFromText, type CardResult, viewButton } from "./commandKit.js";

/**
 * 私信里没写群号时，决定指令作用于哪个群（ADR-0076）。
 *
 * 只管一个群就直接用它；管多个群就回一张卡片让人点。列出来的群都是发起人够权限的，
 * 但点进去走的是**同一条手输指令**，权限会重新校验。
 */

/** 一行 4 个「进入N」正好 12 字，两行一页。 */
const BUTTONS_PER_ROW = 4;
const PAGE_SIZE = BUTTONS_PER_ROW * 2;

export interface GroupScopeRequest {
  /** 当前所在群；私信为 `undefined`。 */
  readonly groupId: string | undefined;
  readonly userId: string;
  /** 动作词之后的参数；只剩 `+<页码>` 或为空才算「没写群号」。 */
  readonly args: readonly string[];
  /** 能执行这条指令的最低群内档位。 */
  readonly level: GroupLevel;
  readonly title: string;
  /** 后面接群号就能执行的指令，如 `/pending`；翻页也用它。 */
  readonly command: string;
  /** 群列表上方的说明。 */
  readonly intro?: ((groups: readonly string[]) => string) | undefined;
  /** 每个群后面的摘要（查看类指令用）。 */
  readonly summary?: ((groupId: string) => string) | undefined;
  /** 数字大的排前面（如待审批条数）。 */
  readonly weight?: ((groupId: string) => number) | undefined;
  /** 追加在导航行末尾的按钮。 */
  readonly extraButtons?: readonly CardButton[] | undefined;
}

export type GroupScope =
  /** 用这个群继续执行。 */
  | { readonly kind: "group"; readonly groupId: string }
  /** 直接回这张选群卡。 */
  | { readonly kind: "card"; readonly card: CardResult }
  /** 不适用（在群里、写了参数、没有够权限的群）：走指令原来的逻辑。 */
  | { readonly kind: "none" };

export function resolveGroupScope(
  helpers: CommandHelpers,
  request: GroupScopeRequest,
): GroupScope {
  // `extractPageToken` 会跳过第一个元素（指令名），这里补一个占位
  const { page, rest } = extractPageToken(["", ...request.args]);
  if (request.groupId !== undefined || rest.length > 0) {
    return { kind: "none" };
  }
  const groups = helpers.manageableGroups(request.userId, request.level);
  const [only] = groups;
  if (only === undefined) {
    return { kind: "none" };
  }
  return groups.length === 1
    ? { kind: "group", groupId: only }
    : { kind: "card", card: groupListCard(helpers, request, groups, page) };
}

function groupListCard(
  helpers: CommandHelpers,
  request: GroupScopeRequest,
  groups: readonly string[],
  requestedPage: number,
): CardResult {
  const { command, summary, weight } = request;
  const sorted = weight
    ? [...groups].sort((left, right) => weight(right) - weight(left))
    : groups;
  const pageCount = Math.ceil(sorted.length / PAGE_SIZE);
  const page = Math.min(requestedPage, pageCount);
  const items = sorted
    .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    .map((groupId) => ({ groupId, label: helpers.displayGroup(groupId) }));
  const enter = items.map(({ label }, index) =>
    viewButton(
      `group-${index + 1}`,
      `进入${index + 1}`,
      "cmd",
      "run",
      `${command} ${label}`,
    ),
  );
  const turn = (id: string, label: string, target: number): CardButton =>
    viewButton(id, label, "cmd", "run", `${command} +${target}`);
  return cardFromText(
    request.title,
    [
      request.intro?.(groups) ?? "请选择要操作的群：",
      `共 ${sorted.length} 个群 · 第 ${page} / ${pageCount} 页`,
      "",
      ...items.map(
        ({ groupId, label }, index) =>
          `${index + 1}. **${label}**${summary ? ` · ${summary(groupId)}` : ""}`,
      ),
    ].join("\n"),
    {
      rows: [
        enter.slice(0, BUTTONS_PER_ROW),
        enter.slice(BUTTONS_PER_ROW),
        [
          ...(page > 1 ? [turn("prev", "上一页", page - 1)] : []),
          ...(page < pageCount ? [turn("next", "下一页", page + 1)] : []),
          viewButton("help", "指令帮助", "help", "home"),
          ...(request.extraButtons ?? []),
        ],
      ],
      footer: [`手动输入：${command} <群号|#群短码>`],
    },
  );
}
