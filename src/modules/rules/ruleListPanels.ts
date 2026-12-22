import { encodeCallback } from "../../bot/callbackData.js";
import type { CardButton } from "../../bot/cardTemplate.js";
import {
  actionButton,
  cardFromText,
  type CardResult,
  viewButton,
} from "../../bot/commandKit.js";
import { PROFILE_ENTRY_YEARS } from "../profile/userProfiles.js";
import type { RulesContext } from "./context.js";
import type { EffectiveGroupConfig } from "./groupConfigCore.js";
import {
  rosterChoiceButton,
  rosterModeButton,
  ruleBackButton,
  ruleClearButton,
  rulePagingButtons,
  ruleRestoreButton,
} from "./ruleButtons.js";
import {
  ROSTER_FIELDS,
  type RosterMode,
  RULE_COLLEGE_PAGE_SIZE,
  RULE_KEYWORD_PAGE_SIZE,
} from "./ruleFields.js";
import {
  groupFooter,
  paginate,
  ruleInheritanceLine,
  rulePanelCard,
  type RulePanelRequest,
} from "./rulePanelKit.js";

/** 列表类子卡：关键词、正则 / 白名单、名单筛选。 */

/** 正则子卡正文里最多列出的白名单人数。 */
const PREVIEW_COUNT = 5;

/**
 * 子卡：关键词（分页逐条删除 + 加词 / 清空）。
 *
 * 正文与按钮都**不带词**：群内明文列出违规词会被平台判「消息内容违规」（真机踩过），
 * 也不该把词表摊在群里给所有人看；完整词表由 `keywordListCard` 走私信。
 */
export function keywordPanel(
  ctx: RulesContext,
  { groupId, notice, page: requested }: RulePanelRequest,
): CardResult {
  const { keywords, keywordExceptions } = ctx.configStore.get(groupId);
  const paged = paginate(keywords, requested, RULE_KEYWORD_PAGE_SIZE);
  const { items, page, pageCount, offset } = paged;

  const rows: CardButton[][] = items.map((_keyword, index) => {
    const serial = offset + index;
    return [
      viewButton(
        `del-${serial}`,
        `删 #${serial + 1}`,
        "rules",
        "delKeyword",
        groupId,
        serial,
        page,
      ),
    ];
  });
  rows.push(
    [
      actionButton("add-keyword", "加词", "/rules add keyword "),
      viewButton("list-keywords", "看词表", "rules", "keywords", groupId, page),
      ...rulePagingButtons(paged, "panelPage", (target) => [
        groupId,
        "keyword",
        target,
      ]),
      ruleClearButton(
        "clear-keywords",
        "清空",
        "本群关键词",
        encodeCallback("rules", "clearKeyword", groupId),
      ),
    ],
    [ruleRestoreButton(groupId, "keyword", { page }), ruleBackButton(groupId)],
  );

  const summary =
    keywords.length > 0
      ? [
          `**关键词**：共 ${keywords.length} 条 · 第 ${page} / ${pageCount} 页`,
          "词表**只走私信**：群内不列出词条（明文列出违规词会被平台判「消息内容违规」，也不该摊给全群看），",
          "点下方「看词表」会把完整编号列表私信给你。",
          `本页序号：#${offset + 1} ~ #${offset + items.length}`,
        ]
      : [
          "**关键词**：（未配置）",
          "",
          "暂无关键词：点「加词」发送 `/rules add keyword <词>`，或手输 `/rules set keywords 广告,刷屏`。",
        ];
  return cardFromText(
    "群规则 · 关键词",
    [
      ...ctx.helpers.renderNotice(notice),
      ...summary,
      `**例外词**：${keywordExceptions.length > 0 ? `共 ${keywordExceptions.length} 条` : "（未配置）"} · 误判时用 \`/rules add exception <词>\` 添加`,
      "",
      ruleInheritanceLine(ctx, groupId, "keywords"),
    ].join("\n"),
    {
      rows,
      footer: [
        groupFooter(ctx, groupId),
        ...(page < pageCount ? [`下一页：/rules keyword +${page + 1}`] : []),
        ...(page > 1 ? [`上一页：/rules keyword +${page - 1}`] : []),
      ],
    },
  );
}

/** 子卡：正则规则 + 用户白名单（§B1）。正则与关键词一样只给条数，内容走私信。 */
export function regexPanel(
  ctx: RulesContext,
  request: RulePanelRequest,
): CardResult {
  const { groupId } = request;
  const { regexRules, userWhitelist } = ctx.configStore.get(groupId);
  const preview = (items: readonly string[]): string[] =>
    items.slice(0, PREVIEW_COUNT).map((item, index) => `${index + 1}. ${item}`);
  const clear = (id: string, label: string, scope: string, field: string) =>
    ruleClearButton(
      id,
      label,
      scope,
      encodeCallback("rules", "clearList", groupId, field),
    );
  return rulePanelCard(
    ctx,
    request,
    "群规则 · 正则 / 白名单",
    [
      `**正则规则**：${regexRules.length > 0 ? `${regexRules.length} 条` : "（未配置）"}`,
      ...(regexRules.length > 0
        ? ["正则内容**只走私信**：点「看正则」查看编号，再用 `/rules del regex <序号>` 删除。"]
        : []),
      `**用户白名单**：${userWhitelist.length > 0 ? `${userWhitelist.length} 人` : "（未配置）"}`,
      ...preview(userWhitelist.map((id) => ctx.helpers.displayUser(id))),
      "",
      "正则命中与关键词**同一条处罚管道**：按本群「命中处罚」执行，多个命中取最高动作。",
      "白名单内用户与审核员一样豁免判断（不警告、不撤回、不处罚、不写审计）。",
      "多条正则用顿号分隔；含顿号的正则请逐条 `/rules add regex <pattern>` 添加。",
    ],
    [
      [
        actionButton("add-regex", "加正则", "/rules add regex "),
        actionButton("add-whitelist", "加白名单", "/rules add whitelist "),
        viewButton("list-regex", "看正则", "rules", "regexes", groupId),
      ],
      [
        clear("clear-regex", "清空正则", "本群正则规则", "regexRules"),
        clear("clear-whitelist", "清空白名单", "本群用户白名单", "userWhitelist"),
      ],
      [ruleRestoreButton(groupId, "regex"), ruleBackButton(groupId)],
    ],
  );
}

/** 子卡：名单筛选（学院点选 + 年级点选，白/黑名单切换）。 */
export function rosterPanel(
  ctx: RulesContext,
  { groupId, notice, page: requested, mode }: RulePanelRequest,
): CardResult {
  const config = ctx.configStore.get(groupId);
  const fields = ROSTER_FIELDS[mode];
  const paged = paginate(
    ctx.helpers.roster()?.listColleges() ?? [],
    requested,
    RULE_COLLEGE_PAGE_SIZE,
  );
  const { items, page, pageCount } = paged;
  const choice = (kind: "college" | "year", value: string) =>
    rosterChoiceButton(groupId, {
      kind,
      value,
      selected: config[fields[kind]].includes(value),
      mode,
      page,
    });

  const colleges =
    items.length > 0
      ? items.map((college) => [choice("college", college)])
      : [
          [
            actionButton(
              "college-manual",
              "手输学院",
              `/rules set ${fields.college} `,
            ),
          ],
        ];
  return cardFromText(
    "群规则 · 名单筛选",
    [
      ...ctx.helpers.renderNotice(notice),
      `**当前模式**：${mode === "allow" ? "白名单（允许）" : "黑名单（禁止）"}`,
      `**学院**：${rosterSummary(config, mode, "college", "学院")} · 第 ${page} / ${pageCount} 页`,
      `**年级**：${rosterSummary(config, mode, "year", "年级")}（点一下切换选中，高亮 = 已选）`,
      "",
      ruleInheritanceLine(ctx, groupId, "allowColleges"),
    ].join("\n"),
    {
      rows: [
        ...colleges,
        [
          rosterModeButton(groupId, "allow", mode === "allow"),
          rosterModeButton(groupId, "deny", mode === "deny"),
          ...rulePagingButtons(paged, "panelPage", (target) => [
            groupId,
            "roster",
            target,
            mode,
          ]),
        ],
        PROFILE_ENTRY_YEARS.map((year) => choice("year", year)),
        [
          ruleRestoreButton(groupId, "roster", { page, mode }),
          ruleBackButton(groupId),
        ],
      ],
      footer: [
        groupFooter(ctx, groupId),
        "学院来自班级库点选；班级库缺失时可用指令按钮手输。",
      ],
    },
  );
}

/** 当前生效的限制：正在看的模式优先展示，都没配就是「不限」。 */
function rosterSummary(
  config: EffectiveGroupConfig,
  mode: RosterMode,
  kind: "college" | "year",
  label: string,
): string {
  for (const shown of [mode, mode === "allow" ? "deny" : "allow"] as const) {
    const values = config[ROSTER_FIELDS[shown][kind]];
    if (values.length > 0) {
      return `${shown === "allow" ? "允许" : "禁止"}${label}：${values.join("、")}`;
    }
  }
  return `${label}：不限`;
}
