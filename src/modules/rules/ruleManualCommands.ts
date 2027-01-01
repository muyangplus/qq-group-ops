import { toggledList, withPage } from "../../bot/manualCommands.js";
import type { RulesContext } from "./context.js";
import {
  DEFAULT_GROUP_ID,
  PUNISH_ACTION_KEYS,
  PUNISH_ACTION_LABELS,
} from "./groupConfigCore.js";
import { isRosterField } from "./ruleFields.js";

/** 规则按钮的等价指令（ADR-0116）；看词表、看正则没有对应指令，保持回调。 */
export function ruleManualCommand(
  ctx: RulesContext,
  action: string,
  args: readonly string[],
  groupId: string | undefined,
): string | undefined {
  if (action === "all") {
    return "/rules all";
  }
  if (action === "overrides") {
    return withPage("/rules overrides", args[0]);
  }
  const [target = "", second = "", third = "", fourth = ""] = args;
  const prefix = targetPrefix(ctx, target, groupId);
  if (prefix === undefined) {
    return undefined;
  }
  switch (action) {
    case "view":
      return `/rules ${prefix}`.trim();
    case "panel":
    case "panelPage":
      return withPage(
        `/rules panel ${prefix}${second}${fourth === "deny" ? " deny" : ""}`,
        third,
      );
    case "toggle":
      return `/rules set ${prefix}${second} ${third}`;
    case "punishToggle": {
      const { punishActions } = ctx.configStore.get(target);
      const next = PUNISH_ACTION_KEYS.filter((key) =>
        key === second ? !punishActions[key] : punishActions[key],
      ).map((key) => PUNISH_ACTION_LABELS[key]);
      return `/rules set ${prefix}punish ${next.join(",") || "none"}`;
    }
    case "rosterToggle":
      return isRosterField(second)
        ? `/rules set ${prefix}${second} ${toggledList(ctx.configStore.get(target)[second], fourth)}`
        : undefined;
    // 词本身不能出现在群里，所以用序号
    case "delKeyword":
      return `/rules del ${prefix}keyword #${Number(second) + 1}`;
    case "clearKeyword":
      return `/rules set ${prefix}keywords clear`;
    case "clearList":
      return `/rules set ${prefix}${second} clear`;
    case "resetPage":
      return `/rules reset ${prefix}${second}`;
    case "resetAll":
      return `/rules reset ${prefix}全部`;
    default:
      return undefined;
  }
}

/** 指令里的目标：本群省略，全局写 `all`，私信写群号；别的群在群里没法指定。 */
function targetPrefix(
  ctx: RulesContext,
  target: string,
  groupId: string | undefined,
): string | undefined {
  if (target === DEFAULT_GROUP_ID) {
    return "all ";
  }
  if (groupId === undefined) {
    return target && `${ctx.helpers.displayGroup(target)} `;
  }
  return target === groupId ? "" : undefined;
}
