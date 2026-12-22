import type { CardButton } from "../../bot/cardTemplate.js";
import type { RichMessage } from "../../bot/richMessages.js";
import type {
  ActivityCardInput,
  ActivityCardServiceOptions,
  ActivityExportLike,
  ActivityStatsLike,
  CardView,
} from "./activityCardsCore.js";
import {
  renderBindGroupsCard,
  renderConfigCard,
  renderRulesCard,
  type BindGroupsCardInput,
  type RulesCardInput,
} from "./activityConfigCards.js";
import { renderManageCard, renderSignupsCard } from "./activityManageCards.js";
import {
  renderFullCard,
  renderMemberCard,
  subscribeButton,
} from "./activityMemberCards.js";

export {
  BIND_GROUP_PAGE_SIZE,
  COLLEGE_PAGE_SIZE,
  SIGNUP_PAGE_SIZE,
  code,
  formatCloseAt,
} from "./activityCardsCore.js";
export type {
  ActivityCardInput,
  ActivityCardServiceOptions,
  ActivityExportLike,
  ActivityStatsLike,
} from "./activityCardsCore.js";

/**
 * 活动卡片服务：持有渲染需要的可选能力（资料、班级库、统计、导出、订阅状态），
 * 具体排版在 `activityMemberCards` / `activityConfigCards` / `activityManageCards`。
 */
export class ActivityCardService {
  private readonly options: ActivityCardServiceOptions;
  private readonly now: () => Date;

  public constructor(options: ActivityCardServiceOptions = {}) {
    this.options = options;
    this.now = options.now ?? (() => new Date());
  }

  /**
   * 后接线：装配统计图片 / CSV 导出。
   *
   * 未装配时管理卡不出「统计图片」、名单卡不出「导出 CSV」（条件渲染）；
   * runtime 在服务创建后调用一次即可。
   */
  public setActivityExtras(extras: {
    stats?: ActivityStatsLike | undefined;
    exportService?: ActivityExportLike | undefined;
  }): void {
    this.options.stats = extras.stats ?? this.options.stats;
    this.options.exportService = extras.exportService ?? this.options.exportService;
  }

  public get statsAvailable(): boolean {
    return this.options.stats !== undefined;
  }

  public get exportAvailable(): boolean {
    return this.options.exportService !== undefined;
  }

  /** 成员卡：发到群里的那张。 */
  public memberCard(input: ActivityCardInput): RichMessage {
    return renderMemberCard(this.view(), input);
  }

  /** 满员广播卡（§B4）。 */
  public fullCard(input: ActivityCardInput): RichMessage {
    return renderFullCard(this.view(), input);
  }

  /** 配置卡（管理者）。 */
  public configCard(input: ActivityCardInput): RichMessage {
    return renderConfigCard(this.view(), input);
  }

  /** 绑定群子卡（管理者）。 */
  public bindGroupsCard(input: BindGroupsCardInput): RichMessage {
    return renderBindGroupsCard(this.view(), input);
  }

  /** 学院 / 年级限制子卡（管理者）。 */
  public rulesCard(input: RulesCardInput): RichMessage {
    return renderRulesCard(this.view(), input);
  }

  /** 管理卡（管理者）。 */
  public manageCard(input: ActivityCardInput): RichMessage {
    return renderManageCard(this.view(), input);
  }

  /** 名单卡（管理者）。 */
  public signupsCard(
    input: ActivityCardInput & { page?: number; full?: boolean },
  ): RichMessage {
    return renderSignupsCard(this.view(), input);
  }

  /** 订阅开关按钮；已订阅显示 `订阅 开`。 */
  public subscribeButton(groupId: string, userId?: string): CardButton {
    return subscribeButton(this.view(), groupId, userId);
  }

  private view(): CardView {
    return { options: this.options, now: this.now() };
  }
}
