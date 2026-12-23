import {
  buildMenu,
  buildUnknownCommandMenu,
  findMenuSection,
  type MenuContext,
} from "./menu.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type { GuideContext } from "./context.js";
import type { CommandResult } from "../../bot/commandKit.js";

/**
 * `/menu` 领域模块：主菜单与各层级菜单的渲染入口。
 *
 * 菜单结构本身定义在 `src/modules/guide/menu.ts`；这里只负责组装 `MenuContext` 并交给它渲染，
 * 供门面 `AdminCommandService.mainMenu()` / `menuMessage()` 与回调 renderer 复用。
 */

/** 主菜单（`/menu`、空 `@机器人`、私信首次交互都走它）。 */
export function mainMenu(
  ctx: GuideContext,
  groupId: string | undefined,
  userId: string,
): RichMessage {
  return buildMenu("main", menuContext(ctx, groupId, userId)).message;
}

/** 回调 renderer 用：渲染菜单的某一级（`cb:menu:open:<section>`）。 */
export function menuMessage(
  ctx: GuideContext,
  section: string | undefined,
  groupId: string | undefined,
  userId: string,
): RichMessage {
  return buildMenu(
    findMenuSection(section) ?? "main",
    menuContext(ctx, groupId, userId),
  ).message;
}

/** 组装菜单上下文（与原门面实现逐字段等价）。 */
export function menuContext(
  ctx: GuideContext,
  groupId: string | undefined,
  userId: string,
): MenuContext {
  const context: MenuContext = {
    userId,
    groupId,
    // 与 buildHelp 保持一致：未注入身份映射时（单元测试）视为已绑定
    bound: ctx.identityMap ? Boolean(ctx.identityMap.getQq(userId)) : true,
    permissions: ctx.permissions,
    hasFaq: (ctx.privateFaq?.listEnabled().length ?? 0) > 0,
  };
  if (ctx.display) {
    context.userLabel = ctx.display.user(userId);
  }
  if (groupId !== undefined) {
    if (ctx.display) {
      context.groupLabel = ctx.display.group(groupId);
    }
    if (ctx.identityMap) {
      context.groupBound = Boolean(ctx.identityMap.getGroupNumber(groupId));
    }
  }
  return context;
}

/** 未知指令：保留原来的报错文案，同时附上菜单入口按钮。 */
export function unknownCommandResult(
  ctx: GuideContext,
  groupId: string | undefined,
  userId: string,
  command: string | undefined,
): CommandResult {
  const rich = buildUnknownCommandMenu(
    command ?? "",
    menuContext(ctx, groupId, userId),
  );
  return { ok: false, text: rich.text, rich };
}

/** `/menu [常用|管理|超管|活动|审核|运营]`：渲染对应层级的交互菜单。 */
export function handleMenu(
  ctx: GuideContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult {
  const query = parts[1];
  const section = findMenuSection(query);
  if (query !== undefined && section === undefined) {
    const main = mainMenu(ctx, groupId, userId);
    return {
      ok: false,
      text:
        `未找到「${query}」菜单。\n` +
        "用法：/menu [常用|管理|超管|活动|审核|运营]\n\n" +
        main.text,
      rich: main,
    };
  }
  // 和按钮一致：群里直接出活动列表
  if (section === "activity" && groupId !== undefined) {
    const list = ctx.activityMenu(groupId, userId);
    return { ok: true, text: list.text, rich: list };
  }
  const view = buildMenu(
    section ?? "main",
    menuContext(ctx, groupId, userId),
  );
  return { ok: view.ok, text: view.message.text, rich: view.message };
}
