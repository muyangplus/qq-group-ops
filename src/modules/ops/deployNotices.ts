import { formatDisplayTime } from "../../kernel/timeFormat.js";
import type {
  DeployPackage,
  InstallErrorCode,
  InstallNotice,
  InstallNoticePending,
} from "./deployTypes.js";

/**
 * 「发现新版本」通知：**先提醒再应用**（ADR-0065 的后续修正，与逐文件模式对齐）。
 *
 * 两种文案：开着自动重启 → 写清什么时候应用；关着 → 写清「到点不会动手」以及怎么手动上线。
 * 按钮由 `main.ts` 渲染（`InstallNotice.pending`），回调走 `cb:deploy:cancel` / `cb:deploy:now`
 * —— 与逐文件模式**共用同一对回调**，所以命令层不用分叉。
 */
export function newVersionNotice(
  version: string,
  pending: InstallNoticePending,
): InstallNotice {
  const { autoApply, currentVersion, deadlineAt, sha256, releaseNotes } = pending;
  const notes = releaseNotes.length > 0 ? ["", ...releaseNotes] : [];
  const lines = [
    `**产物包**：v${version}（已校验通过：sha256 ${sha256.slice(0, 12)}）`,
    `**当前运行**：v${currentVersion.length > 0 ? currentVersion : "unknown"}`,
    ...(autoApply
      ? [
          `**自动应用并重启**：${formatDisplayTime(new Date(deadlineAt))}`,
          ...notes,
          "",
          "到点会自动应用并重启加载新版本（重启期间约几秒不可用），完成后会私信你一条回执。",
          "想改期就点「取消自动应用」（这份投递会被放弃，不会自己再应用），想马上生效就点「立即应用」。",
        ]
      : [
          "**自动重启已关闭**：到点**不会**自动应用 —— 请手动点「立即应用」加载新版本，",
          "或把 `autoRestartOnDeploy` 打开（下一轮扫描会自动应用并重启）。",
          ...notes,
          "",
          "产物包会一直留在 `incoming/` 里等着，**不需要重新发布**。",
          "想先不动就点「取消自动应用」（这份投递会被放弃，重新发布才会再提醒）。",
        ]),
  ];
  return { title: "发现新版本", lines, kind: "new-version", version, pending };
}

/** 失败通知的标题与分类；没列出的原因按「没能应用 / 自证不过」处理。 */
const FAILURE_PRESENTATION: Partial<
  Record<InstallErrorCode, Pick<InstallNotice, "title" | "kind">>
> = {
  sha_mismatch: { title: "部署包校验失败", kind: "half-transferred" },
  unpack_failed: { title: "部署包校验失败", kind: "half-transferred" },
  self_check_failed: { title: "部署包自证不过", kind: "self-check-failed" },
  version_mismatch: { title: "部署包自证不过", kind: "self-check-failed" },
  replace_failed: { title: "部署没能应用", kind: "replace-failed" },
  restart_rejected: { title: "部署没能应用", kind: "replace-failed" },
};

/** 部署失败通知（半传 / 自证失败 / 替换失败 / 重启未受理）。 */
export function failureNotice(
  code: InstallErrorCode,
  meta: DeployPackage,
  message: string,
): InstallNotice {
  const { title, kind } = FAILURE_PRESENTATION[code] ?? {
    title: "部署没能应用",
    kind: "self-check-failed" as const,
  };
  return {
    title,
    lines: [
      `**目标版本**：v${meta.version}`,
      `**原因**：${message}`,
      "",
      code === "sha_mismatch"
        ? "这是**半传**的典型表现（上传没有传完整）。这次部署被拒绝，运行中的机器人不受影响；重新发布一次即可。"
        : "这次部署被拒绝，运行中的机器人不受影响；确认包与 `dist/` 之后再重新发布。",
    ],
    kind,
    version: meta.version,
  };
}
