import { api } from "@/api/client";

/** 平台配置（平台超管 240）：可热改项 + `.env` 只读项。 */

/** 一项可热改配置（`/api/settings`）。 */
export interface AdminApiSettingItem {
  key: string;
  /** `.env` 里对应的键（历史来源；除 `envBacked` 外默认值已搬进代码，见 ADR-0066）。 */
  envKey: string;
  label: string;
  unit: string;
  value: number | boolean | string;
  /** 给人看的一行（复用 `/config` 的 describe）。 */
  display: string;
  /** `env` = 用启动默认值（除 `envBacked` 外是**代码内置值**）；`override` = 已被后台 / `/config` 改过。 */
  source: "env" | "override";
  /** 启动默认值是否真的来自 `.env`（核心项，目前只有展示时区）。 */
  envBacked: boolean;
  /** 只能从这几个里选的项才有。 */
  choices?: Array<{ value: string; label: string }>;
}

/** `.env` 只读项（密钥类不回传值）。 */
export interface AdminApiEnvItem {
  key: string;
  label: string;
  secret: boolean;
  configured: boolean;
  value?: string;
}

export interface AdminApiSettingsView {
  settings: AdminApiSettingItem[];
  env: AdminApiEnvItem[];
  /** 启动加载时发现的问题（坏值 / 未知键）。 */
  issues: string[];
}

export const settingsApi = {
  /** 配置视图（平台超管 240）：可改的热改项 + `.env` 只读项。 */
  settings: (): Promise<AdminApiSettingsView> =>
    api.get<AdminApiSettingsView>("/api/settings"),

  /** 改一项热改配置（立即生效，写审计）。 */
  updateSetting: (
    key: string,
    value: string | number | boolean,
  ): Promise<{ ok: boolean; setting: AdminApiSettingItem }> =>
    api.put<{ ok: boolean; setting: AdminApiSettingItem }>("/api/settings", {
      key,
      value,
    }),

  /** 把一项热改配置恢复成 `.env` 默认值。 */
  clearSetting: (
    key: string,
  ): Promise<{ ok: boolean; setting: AdminApiSettingItem }> =>
    api.del<{ ok: boolean; setting: AdminApiSettingItem }>(
      `/api/settings/${encodeURIComponent(key)}`,
    ),
};
