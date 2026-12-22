import { getLogger } from "../../kernel/logger.js";
import type { PlatformSettingsStore } from "../../modules/settings/platformSettings.js";
import type { AdminApiSettingsWriters } from "../contract/index.js";
import { badRequest } from "../errors.js";
import { buildSettingsView, toSettingItem } from "../settings.js";
import { requireService, type AdminApiBackendContext } from "./context.js";
import type { AdminApiBackend } from "./types.js";

const log = getLogger("admin-api");

export function createSettingsBackend(
  ctx: AdminApiBackendContext,
): AdminApiSettingsWriters &
  Pick<AdminApiBackend, "settings"> {
  const { deps, audit, requireGlobalSuperAdmin } = ctx;

  /** 热改配置存储：没装配就明确回 503（只读巡检进程没有内存态配置）。 */
  const requirePlatform = (): PlatformSettingsStore =>
    requireService(
      deps.platform,
      "本进程没有内存态配置存储：请用机器人进程内的管理监听口改配置。",
    );

  return {
    settings: () =>
      deps.platform ? buildSettingsView(deps.platform) : undefined,

    updateSetting: async (key, value, actorId) => {
      requireGlobalSuperAdmin(actorId, "改平台配置");
      const platform = requirePlatform();
      const trimmed = key.trim();
      const before = platform.valueOf(trimmed);
      const result = await platform.set(trimmed, value);
      if (!result.ok) {
        // 校验失败（键名不存在 / 值不合法）：不写审计、不落库，把中文原因回给界面
        throw badRequest(result.error);
      }
      const item = toSettingItem(result.view);
      audit({
        actorId,
        action: "admin_api:setting_update",
        reason:
          before === undefined
            ? `配置 ${item.key} = ${item.display}`
            : `配置 ${item.key}：${String(before)} → ${item.display}`,
      });
      log.info("admin api updated platform setting", {
        key: item.key,
        actorId,
        source: item.source,
      });
      return item;
    },

    clearSetting: async (key, actorId) => {
      requireGlobalSuperAdmin(actorId, "恢复平台配置");
      const platform = requirePlatform();
      const trimmed = key.trim();
      const cleared = await platform.clear(trimmed);
      if (!cleared.ok) {
        throw badRequest(cleared.error ?? "恢复默认值失败。");
      }
      const view = platform
        .list()
        .find((item) => item.definition.key === trimmed);
      if (!view) {
        throw badRequest(`没有叫「${trimmed}」的可改配置项`);
      }
      const item = toSettingItem(view);
      audit({
        actorId,
        action: "admin_api:setting_clear",
        // 文案按 `envBacked` 区分：只有时区（`TZ`）的默认值真的来自 `.env`，其余是代码内置值
        reason: `配置 ${item.key} 恢复${
          item.envBacked ? " .env 默认值" : "内置默认值"
        }（现为 ${item.display}）`,
      });
      log.info("admin api cleared platform setting", {
        key: item.key,
        actorId,
      });
      return item;
    },
  };
}
