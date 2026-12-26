import { describe, expect, it } from "vitest";

import { deployNoticeCard } from "../src/app/boot/deployment.js";
import { failureNotice, newVersionNotice } from "../src/modules/ops/deployNotices.js";

/** 卡片不合标准时 `renderCard` 会抛错，提醒就发不出去：每种通知都要真的渲染一遍。 */
describe("部署提醒卡片", () => {
  it.each([true, false])("「发现新版本」能渲染，带取消与立即应用（自动应用 = %s）", (autoApply) => {
    const card = deployNoticeCard(
      newVersionNotice("1.2.0", {
        autoApply,
        currentVersion: "1.1.0",
        deadlineAt: new Date(Date.now() + 600_000).toISOString(),
        sha256: "a".repeat(64),
        releaseNotes: ["**更新内容**", "- 修了一个问题"],
      }),
    );
    const text = JSON.stringify(card);
    expect(text).toContain("取消自动应用");
    expect(text).toContain("立即应用");
    expect(card.markdown).toContain("**更新内容**\n- 修了一个问题");
  });

  it("失败提醒能渲染", () => {
    const meta = { version: "1.2.0", commit: "", sha256: "a", distFingerprint: "", builtAt: "" };
    expect(() => deployNoticeCard(failureNotice("sha_mismatch", meta, "包不完整"))).not.toThrow();
  });
});
