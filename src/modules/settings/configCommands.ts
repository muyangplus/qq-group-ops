import { randomUUID } from "node:crypto";

import { AuditStatus, PlatformLevel } from "../../kernel/enums.js";
import { CARD_MAX_ROWS, type CardButton } from "../../bot/cardTemplate.js";
import {
  findDefinition,
  type PlatformSettingsStore,
  type SettingView,
} from "./platformSettings.js";
import type { SettingsContext } from "./context.js";
import {
  actionButton,
  cardFromText,
  type CardResult,
  type CommandResult,
  viewButton,
} from "../../bot/commandKit.js";

/** 每页可放的项数：每行 2 个「填入指令」按钮，留 1 行翻页 / 返回。 */
const ITEMS_PER_PAGE = (CARD_MAX_ROWS - 1) * 2;

function denied(title: string, text: string): { denied: CardResult } {
  const card = cardFromText(title, text, {
    rows: [[viewButton("menu", "返回菜单", "menu", "open", "main")]],
  });
  return { denied: { ...card, ok: false } };
}

/** 权限 / 私信 / 存储三项前置检查；通过后才拿得到配置存储。 */
function openPlatform(
  ctx: SettingsContext,
  userId: string,
  groupId: string | undefined,
): { platform: PlatformSettingsStore } | { denied: CardResult } {
  if (!ctx.permissions.meetsGlobal(userId, PlatformLevel.GlobalSuperAdmin)) {
    return denied("权限不足", "平台配置仅全局超管可查看和修改。");
  }
  if (groupId !== undefined) {
    return denied(
      "请在私信中执行",
      "平台配置**仅可在私信中**修改：请私信机器人发送 /config。",
    );
  }
  if (!ctx.platform) {
    return denied(
      "配置不可用",
      "当前进程不支持平台配置（通常为测试环境）。",
    );
  }
  return { platform: ctx.platform };
}

/**
 * 来源标签：`override` = 库里存了覆盖值；否则是**启动默认值** ——
 * 除 `envBacked` 的核心项（目前只有 `TZ`）以外，那个默认值来自**代码内置值**而不是 `.env`
 * （`.env` 只在启动时导入一次，见 ADR-0066），所以文案必须分开写。
 */
function sourceLabel(view: SettingView): string {
  if (view.source === "override") {
    return "**已覆盖**";
  }
  return view.definition.envBacked === true ? "`.env` 默认" : "内置默认";
}

/**
 * `/config`：平台热配置面板（**仅全局超管、只在私信**）。
 *
 * 卡片键盘打不了自由文本，所以每项只给「填入指令」按钮，数值由超管自己敲；
 * 改完**立即生效**，不需要重启。
 */
export function configPanelCard(
  ctx: SettingsContext,
  userId: string,
  page = 1,
  notice?: string,
): CardResult {
  const access = openPlatform(ctx, userId, undefined);
  if ("denied" in access) {
    return access.denied;
  }
  const { platform } = access;
  const views = platform.list();
  const pageCount = Math.max(1, Math.ceil(views.length / ITEMS_PER_PAGE));
  const current = Math.min(Math.max(1, page), pageCount);
  const visible = views.slice(
    (current - 1) * ITEMS_PER_PAGE,
    current * ITEMS_PER_PAGE,
  );
  return cardFromText(
    pageCount > 1 ? `平台配置（${current}/${pageCount}）` : "平台配置",
    [
      ...ctx.helpers.renderNotice(notice),
      ...visible.map(settingLine),
      "",
      "修改方法：点击「填入指令」后补充数值发送，或直接发送 `/config set <项> <值>`；",
      "如需恢复为启动默认值，请发送 `/config clear <项>`。修改后**立即生效**，无需重启。",
      "以上配置保存在数据库中；`.env` 中的同名项仅在启动时导入一次，之后修改不再生效。",
      ...(platform.issues.length > 0
        ? [
            "",
            "⚠️ 数据库中存在无法读取的覆盖值（已忽略，使用启动默认值）：",
            ...platform.issues.map((issue) => `  · ${issue}`),
          ]
        : []),
    ].join("\n"),
    { rows: [...editRows(visible), navigationRow(current, pageCount)] },
  );
}

function settingLine(view: SettingView): string {
  const { label, key, describe } = view.definition;
  return `- **${label}**（\`${key}\`）：${describe(view.value)} · ${sourceLabel(view)}`;
}

/** 每行 2 个「填入指令」按钮。 */
function editRows(views: readonly SettingView[]): CardButton[][] {
  const buttons = views.map(({ definition: { key, short } }) =>
    actionButton(`${key}Set`, `${short}改`, `/config set ${key} `, {
      fillOnly: true,
    }),
  );
  const rows: CardButton[][] = [];
  for (let index = 0; index < buttons.length; index += 2) {
    rows.push(buttons.slice(index, index + 2));
  }
  return rows;
}

function navigationRow(page: number, pageCount: number): CardButton[] {
  return [
    ...(page > 1
      ? [viewButton("prev", "上一页", "config", "view", page - 1)]
      : []),
    ...(page < pageCount
      ? [viewButton("next", "下一页", "config", "view", page + 1)]
      : []),
    viewButton("menu", "返回菜单", "menu", "open", "main"),
  ];
}

/** `/config`、`/config set <项> <值>`、`/config clear <项>`。 */
export function handleConfig(
  ctx: SettingsContext,
  groupId: string | undefined,
  userId: string,
  parts: readonly string[],
): CommandResult | Promise<CommandResult> {
  const access = openPlatform(ctx, userId, groupId);
  if ("denied" in access) {
    return access.denied;
  }
  const { platform } = access;
  const action = (parts[1] ?? "").trim().toLowerCase();
  if (action === "" || action === "list" || action === "列表") {
    return configPanelCard(ctx, userId, 1);
  }
  const clearing = action === "clear" || action === "清";
  if (!clearing && action !== "set" && action !== "改") {
    return configPanelCard(
      ctx,
      userId,
      1,
      `无法识别的操作「${parts[1]}」。用法： /config、/config set <项> <值>、/config clear <项>。`,
    );
  }
  const key = (parts[2] ?? "").trim();
  if (key === "") {
    return configPanelCard(ctx, userId, 1, "请指定要修改的配置项：/config set <项> <值>。");
  }
  if (clearing) {
    return clearSetting(ctx, platform, userId, key);
  }
  const value = parts.slice(3).join(" ").trim();
  if (value === "") {
    return configPanelCard(ctx, userId, 1, `请填写新值：/config set ${key} <值>。`);
  }
  return setSetting(ctx, platform, userId, key, value);
}

async function setSetting(
  ctx: SettingsContext,
  platform: PlatformSettingsStore,
  userId: string,
  key: string,
  value: string,
): Promise<CommandResult> {
  const result = await platform.set(key, value);
  if (!result.ok) {
    return {
      ok: false,
      text: result.error,
      rich: configPanelCard(ctx, userId, 1, `未修改：${result.error}`).rich,
    };
  }
  writeAudit(ctx, userId, "platform_config_set", `${key}=${String(result.view.value)}`);
  return configPanelCard(
    ctx,
    userId,
    1,
    `已把「${result.view.definition.label}」改为 ${result.view.definition.describe(
      result.view.value,
    )}（立即生效）。`,
  );
}

async function clearSetting(
  ctx: SettingsContext,
  platform: PlatformSettingsStore,
  userId: string,
  key: string,
): Promise<CommandResult> {
  const definition = findDefinition(key);
  const result = await platform.clear(key);
  if (!result.ok) {
    return {
      ok: false,
      text: result.error ?? "修改失败",
      rich: configPanelCard(ctx, userId, 1, `未修改：${result.error ?? ""}`).rich,
    };
  }
  writeAudit(ctx, userId, "platform_config_clear", key);
  return configPanelCard(
    ctx,
    userId,
    1,
    `已把「${definition?.label ?? key}」恢复为启动默认值（${
      definition?.envBacked === true ? "`.env` 中的值" : "代码内置值"
    }）。`,
  );
}

/** 平台级改动都写审计（不挂在任何群上）。 */
function writeAudit(
  ctx: SettingsContext,
  userId: string,
  action: string,
  reason: string,
): void {
  ctx.auditLog.append({
    recordId: randomUUID(),
    groupId: "",
    actorId: userId,
    action,
    status: AuditStatus.Executed,
    reason,
    createdAt: new Date(),
  });
}
