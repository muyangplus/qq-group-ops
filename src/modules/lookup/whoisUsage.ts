/** 映射查询指令的用法文案。 */



export const WHOIS_MENTION_HINT = [
  "无法从 @昵称 反查用户：请在群里**直接 @ 对方**（官方消息会带上对方 id），",
  "或改用 QQ号 / userId / #用户短码。",
].join("\n");

export const WHOIS_USAGE = [
  "用法（仅超级管理员）：",
  "  /whois                                    当前上下文（群聊=本群，私聊=你自己）",
  "  /whois <QQ号|userId|#短码>                 查用户或群的映射",
  "  /whois profile <QQ号|userId|#短码>         查个人资料（姓名/学号/班级/学院/年级）",
].join("\n");
