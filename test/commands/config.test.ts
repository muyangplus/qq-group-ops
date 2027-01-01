import { configPanelCard } from "../../src/modules/settings/configCommands.js";
import { beforeEach, describe, expect, it } from "vitest";

import { loadSettings } from "../../src/kernel/config.js";
import type {
  PlatformSetting,
  PlatformSettingsRepository,
} from "../../src/modules/settings/platformSettingsRepository.js";
import { CommandService } from "../../src/app/commandService.js";
import { PlatformSettingsStore } from "../../src/modules/settings/platformSettings.js";
import {
  auditLog,
  configStore,
  identityMap,
  joinApproval,
  joinAudit,
  joinSync,
  permissions,
} from "../helpers/commandHarness.js";

class FakePlatformSettingsRepository implements PlatformSettingsRepository {
  public readonly rows = new Map<string, string>();

  public async findAll(): Promise<PlatformSetting[]> {
    return [...this.rows.entries()].map(([key, value]) => ({ key, value }));
  }

  public async save(setting: PlatformSetting): Promise<void> {
    this.rows.set(setting.key, setting.value);
  }

  public async remove(key: string): Promise<void> {
    this.rows.delete(key);
  }
}

/**
 * P1：`/config` 热改平台配置 —— 只有全局超管、只在私信；改完立即生效，每次改动写审计。
 */
describe("CommandService · /config", () => {
  let repository: FakePlatformSettingsRepository;
  let platform: PlatformSettingsStore;
  let service: CommandService;

  beforeEach(async () => {
    repository = new FakePlatformSettingsRepository();
    platform = new PlatformSettingsStore(loadSettings({}), repository);
    await platform.load();
    service = new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval,
      joinSync,
      auditLog,
      identityMap,
      platform,
    });
  });

  it("仅全局超管能用", async () => {
    for (const userId of ["member", "mod", "admin"]) {
      const result = await service.handle(undefined, userId, "/config");
      expect(result.ok, userId).toBe(false);
      expect(result.text).toContain("仅全局超管");
    }
  });

  it("仅可在私信中用", async () => {
    const result = await service.handle("g1", "root", "/config");
    expect(result.ok).toBe(false);
    expect(result.text).toContain("仅可在私信中");
  });

  it("面板列出各项的当前值与来源，并按键盘上限分页", async () => {
    const first = await service.handle(undefined, "root", "/config");
    expect(first.ok).toBe(true);
    expect(first.rich!.markdown).toContain("平台配置（1/4）");
    expect(first.rich!.markdown).toContain("扫描周期");
    // 这些项的默认值都在代码里（`.env` 只在启动时导入一次，ADR-0066）
    expect(first.rich!.markdown).toContain("内置默认");
    expect(JSON.stringify(first.rich!.keyboard)).toContain("cb:config:view:2");
    // 每项一个「填入指令」按钮
    expect(JSON.stringify(first.rich!.keyboard)).toContain("/config set scanIntervalMs ");

    const second = await configPanelCard(service.context, "root", 2);
    expect(second.rich.markdown).toContain("平台配置（2/4）");
    expect(second.rich.markdown).toContain("@全体成员总开关**（`mentionEveryoneEnabled`）：关");

    // 第三页是 0.29.0 新增的管理后台三项（会话 / 令牌 / 限流）
    const third = await configPanelCard(service.context, "root", 3);
    expect(third.rich.markdown).toContain("平台配置（3/4）");
    expect(third.rich.markdown).toContain("展示时区");
    // `TZ` 是唯一「默认值真的来自 `.env`」的项：它的来源文案要区分开
    expect(third.rich.markdown).toContain("`.env` 默认");
    expect(third.rich.markdown).toContain("adminApiSessionTtlMinutes");
    expect(third.rich.markdown).toContain("管理后台会话有效期");
  });

  it("改一项：立即生效 + 写库 + 记审计 + 面板显示已覆盖", async () => {
    const changed = await service.handle(
      undefined,
      "root",
      "/config set scanIntervalMs 120000",
    );
    expect(changed.ok, changed.text).toBe(true);
    expect(platform.get("scanIntervalMs")).toBe(120_000);
    await platform.flush();
    expect(repository.rows.get("scanIntervalMs")).toBe("120000");
    expect(changed.rich!.markdown).toContain("立即生效");
    expect(changed.rich!.markdown).toContain("已覆盖");

    const records = auditLog.all();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      groupId: "",
      actorId: "root",
      action: "platform_config_set",
      reason: "scanIntervalMs=120000",
    });
  });

  it("非法值被拒：不改库、不写审计", async () => {
    const bad = await service.handle(
      undefined,
      "root",
      "/config set scanIntervalMs 很多",
    );
    expect(bad.ok).toBe(false);
    expect(platform.get("scanIntervalMs")).toBe(60_000);
    expect(repository.rows.size).toBe(0);
    expect(auditLog.all()).toHaveLength(0);

    const unknown = await service.handle(undefined, "root", "/config set nope 1");
    expect(unknown.ok).toBe(false);
    expect(unknown.rich!.markdown).toContain("不存在名为");
  });

  it("clear 回落到 .env 默认并记审计", async () => {
    await service.handle(undefined, "root", "/config set appealHoldMinutes 30");
    const cleared = await service.handle(
      undefined,
      "root",
      "/config clear appealHoldMinutes",
    );

    expect(cleared.ok).toBe(true);
    expect(platform.get("appealHoldMinutes")).toBe(
      loadSettings({}).appealHoldMinutes,
    );
    await platform.flush();
    expect(repository.rows.has("appealHoldMinutes")).toBe(false);
    expect(auditLog.all().map((record) => record.action)).toEqual([
      "platform_config_set",
      "platform_config_clear",
    ]);
  });

  it("用法不对时回面板并提示，不改任何东西", async () => {
    const typo = await service.handle(undefined, "root", "/config set");
    expect(typo.rich!.markdown).toContain("请指定要修改的配置项");
    const unknownAction = await service.handle(undefined, "root", "/config 删除");
    expect(unknownAction.rich!.markdown).toContain("无法识别的操作");
    expect(repository.rows.size).toBe(0);
  });

  it("没装配平台配置存储时明确拒绝", async () => {
    const bare = new CommandService({
      permissions,
      joinAudit,
      configStore,
      joinApproval,
      joinSync,
      auditLog,
      identityMap,
    });
    const result = await bare.handle(undefined, "root", "/config");
    expect(result.ok).toBe(false);
    expect(result.text).toContain("不支持平台配置");
  });
});
