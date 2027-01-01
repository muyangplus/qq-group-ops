import type { CardButton } from "../../bot/cardTemplate.js";
import { cardFromText, type CardResult, viewButton } from "../../bot/commandKit.js";
import type { OpsContext } from "./context.js";
import { deniedCard, helpButton, isSuperAdmin, procButton } from "./opsCards.js";

function denied(text: string): CardResult {
  return deniedCard("权限不足", text, "restart");
}

function procRow(procLabel?: string): CardButton[] {
  return [procButton(procLabel), helpButton("restart")];
}

function actionRow(): CardButton[] {
  return [viewButton("now", "立即重启", "deploy", "now"), procButton()];
}

function noPending(): CardResult {
  return cardFromText("部署监测", "暂无待上线的新版本。", {
    rows: [procRow()],
  });
}

/** 回调：`cb:deploy:cancel` —— 取消本次自动重启（或包模式的自动应用）。 */
export function deployCancelCard(
  ctx: OpsContext,
  userId: string,
): CardResult {
  if (!isSuperAdmin(ctx, userId)) {
    return denied("取消自动重启仅全局超管可操作。");
  }
  const pending = ctx.deploy?.pending();
  if (!ctx.deploy || !pending) {
    return noPending();
  }
  ctx.deploy.cancel();
  // 两条路径的「取消」语义不同：逐文件 = 产物已在磁盘上、只是不自动重启；包模式 = **放弃这份投递**。
  const isPackage = pending.mode === "package";
  return cardFromText(
    isPackage ? "已取消自动应用" : "已取消自动重启",
    [
      `**新版本**：v${pending.targetVersion}（服务器上已就绪）`,
      isPackage
        ? `**当前运行**：v${pending.currentVersion} —— 运行文件未改动，也不会自动应用。`
        : `**当前运行**：v${pending.currentVersion} —— 机器人继续运行旧版本，**不会再自动重启**。`,
      "",
      isPackage
        ? "本次更新已取消（`incoming/` 中的两个文件已重命名为 `*.cancelled-<ts>`）。如需上线，请**重新发布**，或按 `docs/OPERATIONS.md` 手动恢复重命名后的部署包。"
        : "如需上线，请点击「立即重启」；同一版本不再提醒，部署新版本后会重新提醒。",
    ].join("\n"),
    { rows: [isPackage ? procRow() : actionRow()] },
  );
}

/** 回调：`cb:deploy:now` —— 立即重启加载新版本。 */
export function deployRestartNowCard(
  ctx: OpsContext,
  userId: string,
  replyGroupId?: string,
): CardResult {
  if (!isSuperAdmin(ctx, userId)) {
    return denied("立即重启仅全局超管可操作。");
  }
  const pending = ctx.deploy?.pending();
  if (!ctx.deploy || !pending) {
    return noPending();
  }
  const notice = ctx.helpers.mention(replyGroupId, userId);
  if (!ctx.deploy.restartNow()) {
    return {
      ...cardFromText(
        "重启失败",
        [
          `${notice}**自动重启失败**（重启助手未启动），机器人仍在运行 v${pending.currentVersion}。`,
          "",
          "请查看启动日志或 `data/restart-failed.json`；也可通过命令行手动重启。",
        ].join("\n"),
        { rows: [actionRow()] },
      ),
      ok: false,
    };
  }
  return cardFromText(
    pending.mode === "package" ? "正在应用并重启" : "正在重启",
    [
      pending.mode === "package"
        ? `${notice}正在**应用**部署包并重启到 **v${pending.targetVersion}**（当前 v${pending.currentVersion}）。`
        : `${notice}即将重启到 **v${pending.targetVersion}**（当前 v${pending.currentVersion}）。`,
      "",
      "机器人将短暂离线数秒，完成后会私信发送回执。",
    ].join("\n"),
    { rows: [procRow("重启后查看进程")] },
  );
}

/**
 * 回调：`cb:deploy:rollback` —— **回滚到上一个版本**（ADR-0065 第 3 条）。
 *
 * 回滚不是「把文件换回去就完事」：它走的是与安装新包**同一套**流程
 * （重新应用 `data/packages/` 里的上一个包 → sha 之外的指纹自证 → 整目录替换 → 重启），
 * 所以这里只负责说清「换了什么」，真正的校验与替换交给 `DeployInstaller`。
 *
 * 按钮上已经有官方的二次确认弹窗（`/status proc` 卡片），所以回调进来就直接执行。
 */
export async function deployRollbackCard(
  ctx: OpsContext,
  userId: string,
): Promise<CardResult> {
  if (!isSuperAdmin(ctx, userId)) {
    return denied("回滚仅全局超管可操作。");
  }
  const install = ctx.install;
  const target = install?.rollbackTarget();
  if (!install || !target) {
    return cardFromText(
      "没有可回滚的版本",
      [
        "当前没有可回滚的上一个版本（`data/deploy-state.json` 里没有 `previousVersion`，",
        "或 `data/packages/` 中不存在对应的部署包）。",
        "",
        "手动处理方法见 `docs/OPERATIONS.md` 的「手工救急」。",
      ].join("\n"),
      { rows: [procRow()] },
    );
  }

  const result = await install.rollback();
  const rows = [procRow("回滚后查看进程")];
  if (!result.ok) {
    return {
      ...cardFromText(
        "回滚失败",
        [
          `**目标版本**：v${target.version}（当前 v${target.currentVersion}）`,
          `**原因**：${result.message}`,
          "",
          "运行文件未改动；机器人继续以当前版本运行。",
          "请稍后重试，或按 `docs/OPERATIONS.md` 的「手动救急」处理。",
        ].join("\n"),
        { rows },
      ),
      ok: false,
    };
  }
  return cardFromText(
    "正在回滚",
    [
      `**v${target.currentVersion} → v${target.version}**：上一个部署包已重新应用并通过校验。`,
      `几秒内机器人会重启到 v${target.version}；重启完成后会私信发送回执。`,
      "",
      "回滚不影响下次发布：每次发布均上传完整的部署包。",
    ].join("\n"),
    { rows },
  );
}
