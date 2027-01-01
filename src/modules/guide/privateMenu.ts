import { isDeepStrictEqual } from "node:util";

import type {
  PrivateMenuItem,
  PrivateMenuSubItem,
  QQOfficialAPI,
} from "../../infra/qq/qqOfficial.js";
import { getLogger } from "../../kernel/logger.js";
import { DEFAULT_GROUP_ID } from "../rules/groupConfigCore.js";
import type { GroupSettingsRepository } from "../rules/groupSettingsRepository.js";

const log = getLogger("private-menu");

/** 存在 `group_settings` 的 `__default__` 行里，不加表。 */
const STORAGE_KEY = "privateMenu";

const fill = (name: string, command: string): PrivateMenuSubItem => ({
  name,
  type: "send_message",
  send_message: command,
});

/**
 * 私信输入框上方的菜单（官方 `PUT /v2/menu`）。
 *
 * 点了只是把指令填进输入框，要自己按发送。一级名最多 10 个字符、子项最多 14 个（汉字算 2 个）。
 * 菜单对所有人一样，所以只放普通成员用得到的。
 */
export const PRIVATE_MENU: readonly PrivateMenuItem[] = [
  fill("活动", "/activity"),
  fill("申诉", "/appeal list"),
  {
    name: "更多",
    type: "menu",
    sub_menu_items: [
      fill("常见问答", "/faq"),
      fill("我的资料", "/profile"),
      fill("绑定QQ号", "/bind qq "),
      fill("常用菜单", "/menu"),
      fill("帮助", "/help"),
    ],
  },
];

/**
 * QQ 上现在的菜单是什么情况。
 *
 * `off` 没有菜单；`on` 就是我们这份；`outdated` 是旧版本机器人启用的；`other` 是别处配的。
 */
export type PrivateMenuState = "off" | "on" | "outdated" | "other";

export interface PrivateMenuStatus {
  state: PrivateMenuState;
  /** QQ 上现在的菜单。 */
  current: PrivateMenuItem[];
  /** 停用时会恢复成的菜单（启用前别处配的那份）。 */
  previous?: PrivateMenuItem[] | undefined;
}

/** QQ 上的菜单不是我们启用的，不能直接动。 */
export class PrivateMenuConflictError extends Error {}

interface SavedMenu {
  /** 我们上次写上去的菜单：升级改了菜单之后，靠它认出旧的那份也是我们的。 */
  applied?: PrivateMenuItem[] | undefined;
  previous?: PrivateMenuItem[] | undefined;
}

export interface PrivateMenuServiceOptions {
  api: Pick<QQOfficialAPI, "getPrivateMenu" | "setPrivateMenu">;
  repository?: GroupSettingsRepository | undefined;
}

/**
 * 私信菜单的启用与停用。
 *
 * 菜单会立刻出现在所有人的私信里，所以只在平台超管点了之后才写，启动和升级都不会自动写。
 * 每次先读 QQ 上的现状再动手；别处配的菜单先存起来，停用时恢复。
 */
export class PrivateMenuService {
  private saved: SavedMenu | undefined;

  public constructor(private readonly options: PrivateMenuServiceOptions) {}

  public async status(): Promise<PrivateMenuStatus> {
    const [items, saved] = await Promise.all([
      this.options.api.getPrivateMenu(),
      this.load(),
    ]);
    const current = items.map(normalizeItem);
    const state = stateOf(current, saved);
    return {
      state,
      current,
      ...(saved.previous && state !== "off" && state !== "other"
        ? { previous: saved.previous }
        : {}),
    };
  }

  /** 启用或更新；QQ 上有别处配的菜单时，要 `replace` 才覆盖。 */
  public async enable(replace: boolean): Promise<PrivateMenuStatus> {
    const { state, current, previous } = await this.status();
    if (state === "on") {
      return this.status();
    }
    if (state === "other" && !replace) {
      throw new PrivateMenuConflictError(
        "QQ 上已有其他来源配置的菜单，请确认替换后再启用。",
      );
    }
    const backup = state === "other" ? current : previous;
    // 先存好再覆盖：写到一半退出，原来的菜单也找得回来
    await this.save({ ...(await this.load()), previous: backup });
    const applied = PRIVATE_MENU.map(normalizeItem);
    await this.options.api.setPrivateMenu(applied);
    await this.save({ applied, previous: backup });
    log.info("private menu enabled", { from: state });
    return { state: "on", current: applied, previous: backup };
  }

  /** 停用：恢复启用前的菜单，没有就清空。 */
  public async disable(): Promise<PrivateMenuStatus> {
    const { state, current, previous } = await this.status();
    if (state === "off") {
      return { state, current };
    }
    if (state === "other") {
      throw new PrivateMenuConflictError(
        "QQ 上的菜单已在其他位置修改，并非由机器人启用，未做更改。",
      );
    }
    await this.options.api.setPrivateMenu(previous ?? []);
    await this.save({});
    log.info("private menu disabled", { restored: previous !== undefined });
    return { state: previous ? "other" : "off", current: previous ?? [] };
  }

  private async load(): Promise<SavedMenu> {
    if (!this.saved) {
      const rows = (await this.options.repository?.findAll()) ?? [];
      this.saved = parseSaved(
        rows.find(
          (row) => row.groupId === DEFAULT_GROUP_ID && row.key === STORAGE_KEY,
        )?.value,
      );
    }
    return this.saved;
  }

  private async save(saved: SavedMenu): Promise<void> {
    await this.options.repository?.save({
      groupId: DEFAULT_GROUP_ID,
      key: STORAGE_KEY,
      value: JSON.stringify(saved),
    });
    this.saved = saved;
  }
}

function stateOf(
  current: readonly PrivateMenuItem[],
  saved: SavedMenu,
): PrivateMenuState {
  if (current.length === 0) {
    return "off";
  }
  if (isDeepStrictEqual(current, PRIVATE_MENU.map(normalizeItem))) {
    return "on";
  }
  return saved.applied && isDeepStrictEqual(current, saved.applied)
    ? "outdated"
    : "other";
}

/** 只留和类型有关的字段：QQ 返回时可能带上空的其它字段，直接比会认不出来。 */
function normalizeItem(item: PrivateMenuItem): PrivateMenuItem {
  const { name, type } = item;
  switch (type) {
    case "send_message":
      return { name, type, send_message: item.send_message ?? "" };
    case "link":
      return { name, type, link: item.link ?? "" };
    case "switch":
      return { name, type, ...(item.switch ? { switch: item.switch } : {}) };
    case "menu":
      return {
        name,
        type,
        sub_menu_items: (item.sub_menu_items ?? []).map(
          (child) => normalizeItem(child) as PrivateMenuSubItem,
        ),
      };
    default:
      // 官方以后加了新类型：原样留着，停用时才能完整恢复
      return item;
  }
}

function parseSaved(raw: string | undefined): SavedMenu {
  if (raw === undefined) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as SavedMenu | null;
    return {
      applied: Array.isArray(parsed?.applied) ? parsed.applied : undefined,
      previous: Array.isArray(parsed?.previous) ? parsed.previous : undefined,
    };
  } catch {
    log.warn("invalid saved private menu, ignored");
    return {};
  }
}
