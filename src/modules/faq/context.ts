import type { CommandHelpers } from "../../bot/commandHelpers.js";
import type { PrivateFaqService } from "./faqService.js";

/** 本模块指令 / 回调需要的全部依赖（由 `app/` 装配；只列真正用到的）。 */
export interface FaqContext {
  readonly helpers: CommandHelpers;
  /** 私信常见问答；未装配时 `/faq` 按「还没有问答」回。 */
  readonly privateFaq: PrivateFaqService | undefined;
}
