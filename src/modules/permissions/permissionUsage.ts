/** 权限指令的用法文案与角色词。 */

/** `/perm grant gsuper` 的别名：本群超级管理员。 */
export const GROUP_SUPER_ROLES = new Set([
  "gsuper",
  "groupsuper",
  "群超管",
  "本群超管",
  "群超级管理员",
]);

export const PERM_USAGE = [
  "用法：",
  "/perm list [#群短码|群号]",
  "/perm grant|revoke super <userId|QQ号> - 全局超级管理员",
  "/perm grant|revoke gsuper [#群短码|群号] <userId|QQ号> - 本群超级管理员",
  "/perm grant|revoke admin [#群短码|群号] <userId|QQ号> - 群管理员",
  "/perm grant|revoke mod [#群短码|群号] <userId|QQ号> - 审核员",
  "群里的三种角色授予时可以在最后写天数，到期自动撤销，例如：/perm grant mod <QQ号> 30天",
].join("\n");
