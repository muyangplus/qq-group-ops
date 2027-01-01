import { PlatformLevel, PermissionLevel } from "../../kernel/enums.js";
import { renderCard } from "../../bot/cardTemplate.js";
import type { CardButton } from "../../bot/cardTemplate.js";
import { getLogger } from "../../kernel/logger.js";
import { TEST_MENU_PAGE_COUNT, buildTestMenuCard } from "./testMenu.js";
import type { GuideContext } from "./context.js";
import {
  actionButton,
  cardFromText,
  type CardResult,
  type CommandResult,
  normalize,
  viewButton,
} from "../../bot/commandKit.js";

const log = getLogger("test-commands");

/**
 * `/testmenu` 与 `/testat`：回调翻页试验与「@ 渲染真机自检」（仅全局超级管理员）。
 */
export function handleTestMenu(
  ctx: GuideContext,
    userId: string,
    parts: readonly string[],
  ): CommandResult {
    if (!ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)) {
      return {
        ok: false,
        text: "权限不足：/testmenu 需要全局超管权限。",
        noMention: true,
      };
    }
    const raw = parts[1];
    let page = 1;
    if (raw !== undefined) {
      const parsed = Number.parseInt(raw, 10);
      if (
        Number.isNaN(parsed) ||
        parsed < 1 ||
        parsed > TEST_MENU_PAGE_COUNT
      ) {
        return {
          ok: false,
          text: `页码范围 1-${TEST_MENU_PAGE_COUNT}，例如 /testmenu 2`,
          noMention: true,
        };
      }
      page = parsed;
    }
    const card = buildTestMenuCard(page);
    // §F1：test 模块按现状豁免，不在群里自动 @
    return { ok: true, text: card.text, rich: card, noMention: true };
  }

  /**
   * `/testat [all]`：真机自检「群里 @ 到底怎么发才生效」（仅全局超级管理员）。
   *
   * 已实测（本机真机）：**Markdown 卡片里的 `<@!openid>` 生效**，纯文本 `content` 里的
   * `<@!openid>` 与 `@everyone` 都不生效 —— 与官方内嵌格式文档的暗示相反。所以：
   *
   * 1. 纯文本 `content` + `<@!我>`（实测无效，保留作对照）；
   * 2. Markdown 卡片，首行 `<@!我>`（实测有效）；
   * 3. Markdown 卡片，正文中间的 `<@!我>`（实测有效）；
   * 4. 仅 `/testat all`：用官方写法 @ 一次全体（`/testat all card` 改走 Markdown）。
   *    每群每天只有 1 次，所以一次只试一种通道。旧的 8 种写法已在真机确认无效，不再重发。
   */
export async function handleTestAt(
  ctx: GuideContext,
    groupId: string | undefined,
    userId: string,
    parts: readonly string[],
  ): Promise<CommandResult> {
    if (!ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)) {
      return {
        ok: false,
        text: "权限不足：/testat 需要全局超管权限。",
        noMention: true,
      };
    }
    const sender = ctx.richMessages;
    if (!sender) {
      return { ok: false, text: "发送通道未启用，无法自检。", noMention: true };
    }
    if (!groupId) {
      return {
        ok: false,
        text:
          "请在群内执行 /testat（要验证的是群消息中的 @ 渲染）。\n" +
          "测试 @全体成员：/testat all（会实际提醒全群，每群每天仅限 1 次）。",
        noMention: true,
      };
    }
    const wantAll = normalize(parts[1]) === "all" || parts[1] === "全体";
    const mention = `<@!${userId}>`;
    const lines: string[] = [];
    const failures: string[] = [];

    const record = async (
      label: string,
      result: { ok: boolean; detail: string; mode: string },
    ): Promise<void> => {
      lines.push(
        `${label}：${result.ok ? `已发送（${result.mode}）` : `失败（${result.detail}）`}`,
      );
      if (!result.ok) {
        failures.push(label);
      }
    };

    const first = await sender.sendPlainToGroup(
      groupId,
      `【@测试 1】纯文本 content + 提及：${mention} 这条走 msg_type=0。`,
    );
    await record("1. 纯文本 `content` + `<@!我>`（已知无效，对照）", first);

    const cardFirst = await sender.sendToGroup(groupId, {
      markdown: `${mention}\n\n【@测试 2】这是 Markdown 卡片，**提及放在第一行**。`,
      text: `【@测试 2】Markdown 卡片，提及放在第一行：${mention}`,
    });
    await record("2. Markdown 卡片（首行 @，已知有效）", cardFirst);

    const cardMiddle = await sender.sendToGroup(groupId, {
      markdown: `【@测试 3】这是 Markdown 卡片，提及放在**正文中间**：${mention} 后方仍有文字。`,
      text: `【@测试 3】Markdown 卡片，提及在正文中间：${mention}`,
    });
    await record("3. Markdown 卡片（正文中间 @，已知有效）", cardMiddle);

    if (wantAll) {
      const channel = normalize(parts[2]) === "card" ? "markdown" : "text";
      const result = await ctx.everyoneMention?.probe(
        groupId,
        "【@测试 4】本条会 @全体成员。",
        channel,
      );
      const label = `4. @全体成员（${channel === "text" ? "纯文本" : "Markdown"}）`;
      if (result?.status === "sent") {
        lines.push(`${label}：已发送`);
      } else {
        lines.push(`${label}：未发出（${result?.reason ?? "不可用"}）`);
        failures.push(label);
      }
    }
    const sent = lines.length;

    const card = renderCard({
      title: "@ 测试结果",
      lines: [
        `测试了 ${sent} 条（本条是汇总）：`,
        ...lines,
        "",
        "**请确认：哪几条实际 @ 到了你 / 全体成员？**",
        "判断标准：昵称/「全体成员」被高亮、收到 @ 提醒、手机收到通知。",
        wantAll
          ? "如第 4 条成功提醒全群，可私信发送 `/config set mentionEveryoneEnabled on` 开启总开关。如未提醒，请更换群或于次日使用 `/testat all card` 重试。"
          : "如需测试 @全体成员，请点击下方按钮（会提醒全群，每群每天仅限 1 次）。",
        failures.length > 0
          ? `发送失败的条目：${failures.join("、")}`
          : "",
        "",
        `操作人：${ctx.helpers.displayUser(userId)}`,
      ].filter((line) => line.length > 0),
      rows: [
        [
          actionButton("again", "重新测试", "/testat"),
          actionButton("all", "测试 @全体", "/testat all", {
            style: 3,
            modal: {
              content: "将 @ 全群一次，并使用本群今日的次数，是否继续？",
              confirmText: "发送",
              cancelText: "取消",
            },
          }),
        ],
      ],
    });
    // §F1：test 模块按现状豁免，不在群里自动 @
    return { ok: true, text: card.text, rich: card, noMention: true };
  }

/** `/test`：自检结果卡 + 常用入口。 */
export function testCard(
  ctx: GuideContext,
  groupId: string | undefined,
  userId: string,
): CardResult {
  if (
    !ctx.permissions.meetsInGroup(userId, groupId ?? "", PermissionLevel.Moderator)
  ) {
    log.warn("test permission denied", { groupId, userId });
    const card = renderCard({
      title: "权限不足",
      lines: ["需要审核员或以上权限。"],
      rows: [[viewButton("help", "指令帮助", "help", "home")]],
    });
    return { ok: false, text: card.text, rich: card, noMention: true };
  }
  log.info("test command", { groupId, userId });
  const rows: CardButton[][] = [];
  if (groupId) {
    rows.push([
      viewButton("refresh", "刷新", "test", "view", groupId),
      viewButton("pending", "待审批", "pending", "page", groupId, 1),
      viewButton("rules", "群规则", "rules", "view", groupId),
    ]);
  } else {
    rows.push([viewButton("help", "指令帮助", "help", "home")]);
  }
  const lines = [
    "测试成功：机器人已响应。",
    groupId ? `**群**：${ctx.helpers.displayGroup(groupId)}` : "**当前会话**：私聊",
    `**用户**：${ctx.helpers.displayUser(userId)}`,
  ];
  if (groupId) {
    lines.push(`**待审批申请**：${ctx.joinAudit.pending(groupId).length}`);
    lines.push(
      `**全量消息模式**：${ctx.groupMessageMode?.get(groupId) ?? "unknown"}`,
    );
  }
  const card = cardFromText("自检结果", lines.join("\n"), {
    rows,
    footer: ["机器人状态异常时：查看日志 logs/qq-group-ops.log"],
  });
  // §F1：test 模块按现状豁免，不在群里自动 @
  return { ...card, noMention: true };
}

/** `/test` 的指令入口（回调 renderer 也走它）。 */
export function handleTest(
  ctx: GuideContext,
  groupId: string | undefined,
  userId: string,
): CommandResult {
  return testCard(ctx, groupId, userId);
}


