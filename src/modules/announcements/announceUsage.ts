import { MAX_ANNOUNCEMENTS_PER_GROUP } from "./announcementModel.js";

/** `/announce` 的用法文案（列表为空、参数写错时都回它）。 */
export const ANNOUNCE_USAGE = [
  "用法（本群群管理员）：",
  "  /announce                              列出本群定时发言",
  "  /announce add <分 时 日 月 周> <正文>     新建（纯文本、默认停用）",
  "  /announce set <编号> cron=0 9 * * *      改时间表（cron 5 段，本地时区）",
  "  /announce set <编号> mode=card           形态：card（卡片）/ text（纯文本）",
  "  /announce set <编号> title=作业提醒       卡片标题",
  "  /announce set <编号> text=新正文          改正文",
  "  /announce set <编号> quote=要引用的原文    加引用块（Markdown 引用段落）",
  "  /announce set <编号> btn=查看 /activity   加按钮（最多 5 个；btn=clear 清空）",
  "  /announce set <编号> ref=on              发送时引用回复上一条机器人消息（尽力而为）",
  "  /announce set <编号> image=clear          去掉图片（图片在管理后台上传）",
  "  /announce set <编号> atall=on            到点时 @全体成员（每群每天 1 次，要先打开总开关）",
  "  /announce on|off <编号>                  启用 / 停用",
  "  /announce show <编号>                    预览（含**后五次执行时间**）",
  "  /announce send <编号>                    立即发一条试试（计入每小时上限）",
  "  /announce del <编号>                     删除",
  "  /announce <群号|#群短码> <动作> …          私信里指定群（只管一个群时可省略）",
  "",
  `每个群最多 ${MAX_ANNOUNCEMENTS_PER_GROUP} 条；正文最多 300 字；按钮文字最多 10 字、` +
    `每个按钮要带一条指令。`,
].join("\n");
