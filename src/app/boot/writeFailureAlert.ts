import { escapeCardText, renderCard } from "../../bot/cardTemplate.js";
import { viewButton } from "../../bot/commandKit.js";
import type { WriteQueue } from "../../infra/db/writeQueue.js";
import type { RichMessage } from "../../bot/richMessages.js";

/** 一直写不进去时，隔多久再提醒一次。 */
const REPEAT_INTERVAL_MS = 6 * 60 * 60 * 1_000;

/**
 * 数据库写不进去时告诉订阅了「启动报告」的超管。
 *
 * 写失败的改动只在内存里，重启就没了，而机器人照常回复，光看群里发现不了。
 */
export class WriteFailureAlert {
  private reported = 0;
  private lastSentAt = Number.NEGATIVE_INFINITY;

  public constructor(
    private readonly queue: Pick<WriteQueue, "failures" | "lastError">,
    private readonly send: (card: RichMessage) => Promise<void>,
  ) {}

  public async runOnce(now: number): Promise<void> {
    const { failures } = this.queue;
    if (failures <= this.reported || now - this.lastSentAt < REPEAT_INTERVAL_MS) {
      return;
    }
    const added = failures - this.reported;
    this.reported = failures;
    this.lastSentAt = now;
    await this.send(
      renderCard({
        title: "部分数据写入数据库失败",
        lines: [
          `**写入失败**：${added} 条`,
          `**最近一次**：${escapeCardText(this.queue.lastError ?? "未知错误")}`,
          "",
          "机器人仍可正常回复，但上述改动在重启后会丢失。请检查服务器磁盘空间和数据库写入权限。",
        ],
        rows: [[viewButton("status", "查看状态", "status", "proc")]],
      }),
    );
  }
}
