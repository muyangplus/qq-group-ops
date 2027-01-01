import { encodeCallback } from "../../bot/callbackData.js";
import type { CardButton } from "../../bot/cardTemplate.js";
import { viewButton, viewButtonWithOptions } from "../../bot/commandKit.js";
import type { KeyboardModal } from "../../infra/qq/qqOfficial.js";
import {
  ROSTER_FIELDS,
  RULE_PANEL_FIELDS,
  type RosterMode,
  type RuleField,
  type RulePanelId,
} from "./ruleFields.js";

/** 规则卡片的按钮工厂。按钮 id、文字与回调 data 都是对外契约，不要改。 */

/** 规则「恢复继承 / 清空」类二次确认弹窗。 */
function confirmRuleResetModal(scope: string): KeyboardModal {
  return {
    content: `确认恢复继承？将清除「${scope}」的本群覆盖，恢复为继承上级规则。`,
    confirmText: "确认恢复",
    cancelText: "取消",
  };
}

/** 当前生效的选项用样式 4 高亮。 */
function highlight(button: CardButton, active: boolean): CardButton {
  return active ? { ...button, style: 4 } : button;
}

/** `/rules set` 认的字段名；「自动通过」按钮的回调 data 一直用别名 `autoApprove`。 */
export type RuleButtonField = RuleField | "autoApprove";

/** 点击即把 `field` 设为 `value`，并回到 `panel` 子卡。 */
interface RuleButtonSpec {
  id: string;
  label: string;
  field: RuleButtonField;
  panel: RulePanelId;
}

/** 开关按钮：标签显示**当前状态**（点击后切换）。 */
export function ruleToggleButton(
  groupId: string,
  { id, label, field, panel, enabled }: RuleButtonSpec & { enabled: boolean },
): CardButton {
  return highlight(
    viewButton(
      id,
      `${label} ${enabled ? "开" : "关"}`,
      "rules",
      "toggle",
      groupId,
      field,
      enabled ? "off" : "on",
      panel,
    ),
    enabled,
  );
}

/** 枚举按钮：`● ` 标当前值。 */
export function ruleChoiceButton(
  groupId: string,
  {
    id,
    label,
    field,
    panel,
    value,
    selected,
  }: RuleButtonSpec & { value: string; selected: boolean },
): CardButton {
  return highlight(
    viewButton(
      id,
      `${selected ? "● " : ""}${label}`,
      "rules",
      "toggle",
      groupId,
      field,
      value,
      panel,
    ),
    selected,
  );
}

/**
 * 名单子卡的学院 / 年级按钮：点一下切换选中，其余已选项不变。
 *
 * 学院独占一行，用 `● ` 标已选；年级 5 个一行，加 `● ` 会超过一行 12 字，只用高亮（正文会列出已选）。
 */
export function rosterChoiceButton(
  groupId: string,
  {
    kind,
    value,
    selected,
    mode,
    page,
  }: {
    kind: "college" | "year";
    value: string;
    selected: boolean;
    mode: RosterMode;
    page: number;
  },
): CardButton {
  return highlight(
    viewButton(
      `${kind}-${value}`,
      `${selected && kind === "college" ? "● " : ""}${value}`,
      "rules",
      "rosterToggle",
      groupId,
      ROSTER_FIELDS[mode][kind],
      mode,
      value,
      page,
    ),
    selected,
  );
}

/**
 * 名单子卡的白/黑名单切换按钮：用 `panelPage` 打开同一子卡的另一个模式。
 *
 * 不能用 `toggle`——那是「设置某字段」的回调，`/rules set` 里没有 `rosterMode` 字段。
 * 与翻页按钮同一行（3+3+3+3 = 12 字），所以只用高亮、不加 `● `。
 */
export function rosterModeButton(
  groupId: string,
  mode: RosterMode,
  selected: boolean,
): CardButton {
  return highlight(
    viewButton(
      `roster-${mode}`,
      mode === "allow" ? "白名单" : "黑名单",
      "rules",
      "panelPage",
      groupId,
      "roster",
      1,
      mode,
    ),
    selected,
  );
}

/** 打开某张子卡。 */
export function rulePanelButton(
  groupId: string,
  panel: RulePanelId,
  label: string,
  id = `panel-${panel}`,
): CardButton {
  return viewButton(id, label, "rules", "panel", groupId, panel);
}

/** 上一页 / 下一页（到头的那一侧不出现）；`args` 给出目标页的回调参数。 */
export function rulePagingButtons(
  { page, pageCount }: { page: number; pageCount: number },
  action: string,
  args: (page: number) => readonly (string | number)[],
): CardButton[] {
  const buttons: CardButton[] = [];
  if (page > 1) {
    buttons.push(viewButton("prev", "上一页", "rules", action, ...args(page - 1)));
  }
  if (page < pageCount) {
    buttons.push(viewButton("next", "下一页", "rules", action, ...args(page + 1)));
  }
  return buttons;
}

/** 带二次确认的清空按钮。 */
export function ruleClearButton(
  id: string,
  label: string,
  scope: string,
  callbackData: string,
): CardButton {
  return viewButtonWithOptions(id, label, callbackData, {
    modal: confirmRuleResetModal(scope),
  });
}

/** 「恢复本页继承」按钮（二次确认，服务端再按 {@link RULE_PANEL_FIELDS} 过滤字段）。 */
export function ruleRestoreButton(
  groupId: string,
  panel: RulePanelId,
  options: {
    fields?: readonly RuleField[] | "all";
    page?: number;
    mode?: RosterMode;
  } = {},
): CardButton {
  const { fields = RULE_PANEL_FIELDS[panel], page = 1, mode = "allow" } = options;
  return ruleClearButton(
    `reset-${panel}`,
    "恢复本页继承",
    "本页字段",
    encodeCallback(
      "rules",
      "resetPage",
      groupId,
      panel,
      fields === "all" ? fields : fields.join(","),
      page,
      mode,
    ),
  );
}

export function ruleBackButton(groupId: string): CardButton {
  return viewButton("back", "返回规则", "rules", "view", groupId);
}

export function rulesHelpButton(): CardButton {
  return viewButton("help", "规则帮助", "help", "topic", "rules");
}
