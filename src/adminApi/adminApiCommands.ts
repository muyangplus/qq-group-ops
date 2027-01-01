import { getLogger } from "../kernel/logger.js";
import type { AdminApiContext } from "./commandContext.js";
import type { AdminApiLoginDenial } from "./loginLink.js";
import { cardFromText, type CommandResult, viewButton } from "../bot/commandKit.js";

const log = getLogger("admin-commands");

const ADMIN_USAGE = [
  "用法（全局超管、群管理员、审核员可用，仅在私信）：",
  "  /admin login        签发一次性登录令牌，并给出管理后台登录链接",
  "  /admin status       查看管理 API 是否开启",
].join("\n");

const LOGIN_DENIALS: Record<AdminApiLoginDenial, string> = {
  no_role: "管理后台仅限全局超管、群管理员和审核员使用，当前账号不具备上述身份。",
  group_login_off:
    "全局超管关闭了群管理员登录后台（设置项 `adminApiGroupLogin`），当前仅全局超管可登录。",
  not_listed: "当前账号不在 `ADMIN_API_ALLOWED_OPENIDS` 白名单中，请联系机器人的部署人员。",
};

/**
 * `/admin`：管理后台登录令牌（E1-b，认证方案 B2）。
 *
 * 为什么只在私信：令牌等价于登录凭据，发在群里等于把后台入口贴给全群。
 * 令牌只存 sha256、一次性、默认 10 分钟过期；浏览器兑换后才种会话 cookie。
 */
export async function handleAdmin(
  ctx: AdminApiContext,
  groupId: string | undefined,
  operatorId: string,
  parts: readonly string[],
): Promise<CommandResult> {
  const action = (parts[1] ?? "").trim().toLowerCase();
  const service = ctx.adminApi;

  if (!service) {
    return deny("管理后台", "功能不可用：当前进程未连接数据库。");
  }
  if (!service.enabled) {
    return deny(
      "管理后台未开启",
      "管理 API 未开启（`ADMIN_API_ENABLED`）。请开启并重启管理 API 进程后重试。",
    );
  }
  if (groupId !== undefined) {
    return deny(
      "请在私信中执行",
      "登录令牌属于凭据，仅可通过私信获取。",
    );
  }
  const denial = service.denialFor(operatorId);
  if (denial !== undefined) {
    return deny("权限不足", LOGIN_DENIALS[denial]);
  }

  if (action === "status" || action === "状态") {
    const card = cardFromText(
      "管理后台状态",
      "管理 API：**已开启**\n登录令牌：一次性、默认 10 分钟过期\n用 `/admin login` 获取登录链接。",
      { rows: [[viewButton("help", "指令帮助", "help", "home")]] },
    );
    return { ok: true, text: card.text, rich: card.rich };
  }

  if (action === "" || action === "login" || action === "登录") {
    const issued = await service.issueFor(operatorId);
    // 只记"谁要了令牌"，不记令牌本身
    log.info("admin api login token issued", { operatorId, ttlMs: issued.ttlMs });
    const minutes = Math.round(issued.ttlMs / 60_000);
    const lines = ["**一次性登录令牌**（仅可使用一次，过期失效）：", "", `\`${issued.token}\``, ""];
    if (issued.link !== undefined) {
      lines.push(
        "**登录链接**（点击即可登录）：",
        "",
        issued.link,
        "",
        "如链接无法打开，请进入后台登录页，粘贴上方的令牌。",
      );
    } else {
      lines.push(
        "未配置 `ADMIN_API_PUBLIC_BASE_URL`，仅提供令牌。请打开后台登录页并粘贴令牌。",
      );
    }
    lines.push(
      "",
      "登录后仅可查看和处理有权限的群。",
      "",
      `有效期约 ${minutes} 分钟。此消息包含登录凭据，**请勿转发**。令牌使用后失效，再次登录请重新发送 /admin login。`,
    );
    const card = cardFromText("管理后台登录", lines.join("\n"), {
      rows: [[viewButton("help", "指令帮助", "help", "home")]],
    });
    return { ok: true, text: card.text, rich: card.rich };
  }

  const card = cardFromText("管理后台", ADMIN_USAGE, {
    rows: [[viewButton("help", "指令帮助", "help", "home")]],
  });
  return { ok: false, text: card.text, rich: card.rich };
}

function deny(title: string, text: string): CommandResult {
  const card = cardFromText(title, text);
  return { ok: false, text: card.text, rich: card.rich };
}
