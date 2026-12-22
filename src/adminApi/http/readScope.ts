import { PermissionLevel, PlatformLevel } from "../../kernel/enums.js";
import type { AdminApiReadAccess } from "../contract/index.js";
import { badRequest, forbidden } from "../errors.js";

/** 一次被拒的读取（写日志与审计用）。 */
export interface ReadDenial {
  reason: string;
  /** 相关群；平台级端点为空串。 */
  groupId: string;
}

/**
 * 一次请求的只读范围（E1-g）。
 *
 * 平台级信息要平台超管 240；群级数据按「本群档位」裁剪或拒绝（审核员 120 = 能看，
 * 群管理员 130 = 能改）。`access` 为 `undefined` 表示不限制：机器令牌（运维自己配的
 * 服务凭据）视为平台级只读，未装配 `readAccessOf` 时全量放行。
 */
export class ReadScope {
  public constructor(
    private readonly access: AdminApiReadAccess | undefined,
    private readonly onDenied: (denial: ReadDenial) => void,
  ) {}

  /** 是否能看全平台的数据。 */
  public get platform(): boolean {
    return (
      this.access === undefined ||
      this.access.platformLevel >= PlatformLevel.GlobalSuperAdmin
    );
  }

  /** 平台级端点：不是平台超管就 403。 */
  public requirePlatform(): void {
    if (this.platform) {
      return;
    }
    this.onDenied({ reason: "需要平台超级管理员（240）", groupId: "" });
    throw forbidden("权限不足：需要平台超级管理员。");
  }

  /** 群级端点：本群档位不够就 403。 */
  public requireGroup(
    groupId: string,
    level: number = PermissionLevel.Moderator,
  ): void {
    if (this.access === undefined || this.levelIn(groupId) >= level) {
      return;
    }
    this.onDenied({ reason: `需要本群档位 ${level}`, groupId });
    throw forbidden("权限不足：本群权限不够。");
  }

  /**
   * 「平台看全量、其余人看本群」的端点：平台超管不受限；
   * 其余人必须带 `?group=`，并按该群档位判定。
   *
   * @param platformOnly 不带群时的说明，例如「能看全量申诉」。
   */
  public requireGroupUnlessPlatform(
    groupId: string | undefined,
    platformOnly: string,
    level: number = PermissionLevel.Moderator,
  ): void {
    if (this.platform) {
      return;
    }
    if (groupId === undefined) {
      throw badRequest(`需要 ?group=<群 ID>：只有平台超级管理员${platformOnly}。`);
    }
    this.requireGroup(groupId, level);
  }

  /** 列表裁剪：平台超管看全部，其余人只留自己够审核员（120）的群。 */
  public visible<T extends { groupId: string }>(items: readonly T[]): readonly T[] {
    return this.platform ? items : items.filter((item) => this.canSee(item.groupId));
  }

  /** 能不能看这个群的记录：平台超管都能，其余人要本群审核员（120）。 */
  public canSee(groupId: string): boolean {
    return this.platform || this.levelIn(groupId) >= PermissionLevel.Moderator;
  }

  private levelIn(groupId: string): number {
    return (
      this.access?.groups.find((group) => group.groupId === groupId)?.level ?? 0
    );
  }
}
