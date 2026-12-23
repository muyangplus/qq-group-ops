import { PermissionLevel, PlatformLevel } from "../../kernel/enums.js";
import { encodeCallback } from "../../bot/callbackData.js";
import { renderCard, escapeCardText, type CardButton, type CardSpec } from "../../bot/cardTemplate.js";
import type { PermissionService } from "../permissions/permissions.js";
import type { RichMessage } from "../../bot/richMessages.js";

/**
 * QQ 端系统交互菜单。
 *
 * 两层结构：主菜单 `/menu` → 管理菜单 / 超管菜单 → 点了就是功能本身。
 * 管理菜单一张卡放齐审核和运营（ADR-0108）；`/menu review`、`/menu ops` 仍可手输。
 *
 * 按钮全部是**指令按钮**（`action.type = 2`）：点击等价于发送对应指令，因此不需要
 * 新增任何事件类型，权限校验、审计与降级逻辑与手输指令完全一致。需要参数的指令
 * （如 `/approve <申请ID>`）在正文里给出用法，不带按钮，避免出现点不动的死按钮。
 *
 * 权限过滤与 `/help` 一致：看不到的入口不会出现在卡片上；直接调用 `/menu admin`
 * 这类越权入口会被拒绝。
 */
export type MenuSection =
  | "main"
  | "activity"
  | "admin"
  | "review"
  | "ops"
  | "super";

export const MENU_SECTIONS: readonly MenuSection[] = [
  "main",
  "activity",
  "admin",
  "review",
  "ops",
  "super",
];

const SECTION_ALIASES = new Map<string, MenuSection>(Object.entries({
  main: "main",
  menu: "main",
  主菜单: "main",
  首页: "main",
  home: "main",
  常用: "main",
  常用菜单: "main",
  admin: "admin",
  manage: "admin",
  管理: "admin",
  管理菜单: "admin",
  super: "super",
  超管: "super",
  超管菜单: "super",
  超级管理员: "super",
  activity: "activity",
  活动: "activity",
  活动报名: "activity",
  review: "review",
  审核: "review",
  审核操作: "review",
  ops: "ops",
  operation: "ops",
  运营: "ops",
  活动运营: "ops",
} as const));

export function findMenuSection(input: string | undefined): MenuSection | undefined {
  if (!input) {
    return undefined;
  }
  return SECTION_ALIASES.get(input.trim().toLowerCase());
}

export interface MenuContext {
  userId: string;
  /** 群上下文；私信时为 undefined。 */
  groupId?: string | undefined;
  /** 调用方解析好的展示名（群号 / 短码）。 */
  groupLabel?: string | undefined;
  /** 调用方解析好的展示名（QQ号 / 短码）。 */
  userLabel?: string | undefined;
  /** 用户是否已绑定自己的 QQ 号。 */
  bound: boolean;
  /** 本群是否已绑定群号；私信时为 undefined。 */
  groupBound?: boolean | undefined;
  permissions: PermissionService;
  /** 有没有启用中的常见问答（没有就不给入口）。 */
  hasFaq?: boolean | undefined;
}

export interface MenuAccess {
  isSuperAdmin: boolean;
  isGroupSuperAdmin: boolean;
  /** 审核员及以上（本群；私信时=在任一群拥有该角色）。 */
  canModerate: boolean;
  /** 群管理员及以上（本群；私信时=在任一群拥有该角色）。 */
  canAdmin: boolean;
}

export interface MenuView {
  section: MenuSection;
  ok: boolean;
  message: RichMessage;
}

export function resolveMenuAccess(context: MenuContext): MenuAccess {
  const { permissions, userId, groupId } = context;
  const isSuperAdmin = permissions.meetsGlobal(
    userId,
    PlatformLevel.GlobalSuperAdmin,
  );
  const isGroupSuperAdmin = groupId
    ? permissions.isGroupSuperAdmin(userId, groupId)
    : false;
  // 群内：全局超管折算 140，天然覆盖这两档，一次 `meetsInGroup` 即可；
  // 私信：没有群上下文 → 「在任一群达到该档」，或本身就是全局超管。
  const canModerate = groupId
    ? permissions.meetsInGroup(userId, groupId, PermissionLevel.Moderator)
    : isSuperAdmin ||
      permissions.meetsAnywhere(userId, PermissionLevel.Moderator);
  const canAdmin = groupId
    ? permissions.meetsInGroup(userId, groupId, PermissionLevel.GroupAdmin)
    : isSuperAdmin ||
      permissions.meetsAnywhere(userId, PermissionLevel.GroupAdmin);
  return { isSuperAdmin, isGroupSuperAdmin, canModerate, canAdmin };
}

/** 渲染指定层级的菜单；越权时返回 `ok: false` 的说明卡片。 */
export function buildMenu(section: MenuSection, context: MenuContext): MenuView {
  const access = resolveMenuAccess(context);
  const spec = buildSpec(section, context, access);
  return {
    section,
    ok: spec.ok,
    message: renderCard(spec.card),
  };
}

interface SpecResult {
  ok: boolean;
  card: CardSpec;
}

/**
 * 「未知指令」回复：保留原来的报错语义，同时附上菜单入口按钮。
 *
 * 纯文本降级由模板生成，仍然包含「未知指令」与全部可用指令，因此不支持按钮的客户端
 * 也不会失去可用性。
 */
export function buildUnknownCommandMenu(
  command: string,
  context: MenuContext,
): RichMessage {
  const access = resolveMenuAccess(context);
  const main = mainCard(context, access);
  return renderCard({
    title: "未知指令",
    lines: [
      `未知指令：${escapeCardText(command) || "（空）"}`,
      "输入 /help 查看全部指令，或使用下面的菜单。",
      "",
      ...(main.lines ?? []),
    ],
    rows: main.rows,
    footer: main.footer,
  });
}

function buildSpec(
  section: MenuSection,
  context: MenuContext,
  access: MenuAccess,
): SpecResult {
  if (!context.bound && section !== "main") {
    return denial("请先绑定 QQ 号：/bind qq <QQ号>");
  }
  switch (section) {
    case "main":
      return { ok: true, card: mainCard(context, access) };
    case "activity":
      return { ok: true, card: activityCard(context) };
    case "admin":
      if (!access.canModerate) {
        return denial("需要审核员及以上权限（/perm grant mod）。");
      }
      return { ok: true, card: adminCard(context, access) };
    case "review":
      if (!access.canAdmin) {
        return denial("需要群管理员及以上权限（/perm grant admin）。");
      }
      return { ok: true, card: reviewCard(context) };
    case "ops":
      if (!access.canAdmin) {
        return denial("需要群管理员及以上权限（/perm grant admin）。");
      }
      return { ok: true, card: opsCard(context) };
    case "super":
      // 超管菜单是平台级入口：/perm、/rules all、/whois、/bind user|groupid、/notify all
      // 都只有全局超级管理员能做；本群超管请用管理菜单。
      // §F2：即使在群里明确请求，也只对全局超管说明「去私信」，不在群卡片上暴露平台级入口。
      if (!access.isSuperAdmin) {
        return denial(
          access.isGroupSuperAdmin
            ? "本群超级管理员请使用管理菜单（/menu admin）。"
            : "需要全局超级管理员权限。",
        );
      }
      if (context.groupId !== undefined) {
        return denial("超管菜单是平台级入口，请在私信中发送 /menu 超管 查看。");
      }
      return { ok: true, card: superCard(context) };
  }
}

function denial(reason: string): SpecResult {
  return {
    ok: false,
    card: {
      title: "权限不足",
      lines: [reason],
      rows: [[backButton()]],
    },
  };
}

/**
 * 常用菜单（§F2）：默认触发（`/menu` 无参数、群里空 @机器人、私信首次交互、未知指令回复）
 * 一律是这张卡。
 *
 * 入口只保留普通成员真正会用到的能力；**管理 / 超管入口只在私信出现**，
 * 群里绝不通过卡片主动暴露管理类功能（管理员在群里要手动发 `/menu 管理`）。
 */
function mainCard(context: MenuContext, access: MenuAccess): CardSpec {

  const rows: CardButton[][] = [];
  // 问答只在私信里回复，群里不放入口
  const faq =
    context.hasFaq === true && context.groupId === undefined
      ? [cmdButton("faq", "常见问答", "/faq")]
      : [];
  if (context.bound) {
    rows.push([
      cmdButton("help", "帮助", "/help"),
      cmdButton("profile", "我的资料", "/profile"),
      cmdButton("myperm", "我的权限", "/myperm"),
    ]);
    rows.push([
      // 直接出活动列表：中间那张只有一个按钮的「活动」卡不用再点一次
      cmdButton("activity", "活动", "/activity"),
      cmdButton("appeal", "申诉", "/appeal list"),
      ...faq,
    ]);
  } else {
    rows.push([
      cmdButton("help", "帮助", "/help"),
      button("bind", "绑定账号", "/bind qq 你的QQ号"),
      ...faq,
    ]);
  }

  // 管理 / 超管入口只在私信生成：群里看不到任何管理类入口按钮。
  if (context.groupId === undefined) {
    const management: CardButton[] = [];
    if (access.canModerate) {
      management.push(menuButton("admin", "管理菜单", "admin"));
    }
    if (access.isSuperAdmin) {
      management.push(menuButton("super", "超管菜单", "super"));
    }
    if (management.length > 0) {
      rows.push(management);
    }
  }

  // 文案要求：常用菜单**只保留标题 + 按钮**，不写任何正文与引导文字
  return {
    title: "常用菜单",
    lines: [],
    rows,
    // 空串 = 不渲染引导行
  };
}

function activityCard(context: MenuContext): CardSpec {
  return {
    title: "活动",
    lines: [],
    rows: [[cmdButton("list", "活动列表", "/activity"), backButton()]],
  };
}

/** 审核员能做的都在这张卡上；群管理员多一行运营入口。 */
function adminCard(context: MenuContext, access: MenuAccess): CardSpec {
  const rows: CardButton[][] = [
    [
      cmdButton("pending", "待审批", "/pending"),
      cmdButton("punish", "处罚记录", "/punish list"),
      cmdButton("blacklist", "黑名单", "/blacklist"),
    ],
    [
      cmdButton("rules", "群规则", "/rules"),
      cmdButton("audit", "审计", "/audit"),
      cmdButton("status", "状态", "/status"),
    ],
  ];
  if (access.canAdmin) {
    rows.push([
      cmdButton("announce", "定时发言", "/announce"),
      cmdButton("vote", "群投票", "/vote"),
      cmdButton("form", "收集表", "/form"),
    ]);
  }
  rows.push([
    cmdButton("sync", "同步申请", "/sync"),
    cmdButton("test", "自检", "/test"),
    ...(access.canAdmin ? [cmdButton("notify", "通知中心", "/notify")] : []),
  ]);
  rows.push([
    // 登录链接是凭据，只在私信里给
    ...(context.groupId === undefined
      ? [cmdButton("adminLogin", "登录后台", "/admin login")]
      : []),
    backButton(),
  ]);
  return { title: "管理菜单", lines: [], rows };
}

function reviewCard(context: MenuContext): CardSpec {
  return {
    title: "审核操作",
    lines: [],
    rows: [
      [
        cmdButton("pending", "待审批", "/pending"),
        cmdButton("sync", "同步", "/sync"),
      ],
      [
        cmdButton("punish", "处罚记录", "/punish list"),
        cmdButton("blacklist", "黑名单", "/blacklist"),
      ],
      [menuButton("admin", "管理菜单", "admin"), backButton()],
    ],

  };
}

function opsCard(context: MenuContext): CardSpec {
  return {
    title: "活动运营",
    lines: [],
    rows: [
      [
        cmdButton("list", "活动列表", "/activity"),
        cmdButton("pending", "待审批", "/pending"),
        cmdButton("vote", "群投票", "/vote"),
      ],
      [menuButton("admin", "管理菜单", "admin"), backButton()],
    ],
  };
}

function superCard(context: MenuContext): CardSpec {
  return {
    title: "超管菜单",
    // 文案要求：菜单只做导航，指令用法一律在 /help 里
    lines: [],
    rows: [
      [
        cmdButton("perm", "权限", "/perm list"),
        cmdButton("globalRules", "全局规则", "/rules all"),
        cmdButton("alias", "别名表", "/alias"),
      ],
      [
        cmdButton("blacklistGlobal", "全局黑名单", "/blacklist list 全局"),
        cmdButton("notify", "通知中心", "/notify"),
      ],
      [
        cmdButton("config", "平台配置", "/config"),
        cmdButton("proc", "进程状态", "/status proc"),
      ],
      [
        cmdButton("notifyTest", "推送自检", "/notify test"),
        cmdButton("testmenu", "翻页测试", "/testmenu"),
        cmdButton("testat", "@测试", "/testat"),
      ],
      [
        menuButton("admin", "管理菜单", "admin"),
        cmdButton("help", "帮助", "/help"),
        backButton(),
      ],
    ],
  };
}

/** 需要参数的指令：仍然用指令按钮（点击=把指令填进输入框，用户补参数后发送）。 */
function button(id: string, label: string, command: string): CardButton {
  return { id, label, command };
}

/** 固定指令入口：用回调自动执行（标准：无需参数的固定动作走回调）。 */
function cmdButton(id: string, label: string, command: string): CardButton {
  return { id, label, callbackData: encodeCallback("cmd", "run", command) };
}

/** 菜单导航：用回调直接打开某个菜单层级。 */
function menuButton(
  id: string,
  label: string,
  section: MenuSection,
): CardButton {
  return { id, label, callbackData: encodeCallback("menu", "open", section) };
}

function backButton(): CardButton {
  return menuButton("back", "返回", "main");
}
