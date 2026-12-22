import type { AdminApiSettingItem } from "../settings.js";

/** 平台热配置：写操作。 */
export interface AdminApiSettingsWriters {
  /**
   * 改一项**热改配置**（平台级，240）。
   *
   * 走的仍然是机器人 `/config` 那一套（`PlatformSettingsStore.set`：校验 → 落库 → 立即生效），
   * 管理 API 只是把它搬到网页上；密钥类 `.env` 项不在可改范围内（只读展示）。
   */
  updateSetting(
    key: string,
    value: string,
    actorId: string,
  ): Promise<AdminApiSettingItem>;
  /**
   * 把一项热改配置恢复成**启动默认值**（代码内置值；只有 `displayTimezone` 是 `.env` 里的值）。
   *
   * 只有确实覆盖过才动库，见 `PlatformSettingsStore.clear`。
   */
  clearSetting(key: string, actorId: string): Promise<AdminApiSettingItem>;
}
