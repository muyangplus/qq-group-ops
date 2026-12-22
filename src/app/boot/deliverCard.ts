import { getLogger } from "../../kernel/logger.js";
import type { Runtime } from "../runtimeTypes.js";
import type { RichMessage } from "../../bot/richMessages.js";

const log = getLogger("main");

/** 把一张卡逐个私信给收件人；投递失败只记日志（启动 / 重启通知都不能影响主流程）。 */
export async function deliverCard(
  runtime: Runtime,
  recipients: readonly string[],
  card: RichMessage,
  failure: string,
): Promise<void> {
  for (const userId of recipients) {
    const result = await runtime.notifications.sendPrivateCard(userId, card);
    if (!result.ok) {
      log.warn(failure, { userId, detail: result.detail });
    }
  }
}
