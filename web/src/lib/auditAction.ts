/**
 * 审计动作码 → 中文。
 *
 * 同一件事在机器人里做和在后台做，动作码不同（后台的带 `admin_api:` 前缀），名字写成一样，
 * 后台的那条在筛选里注明「（后台）」。没收录的动作原样显示，不藏掉。
 */
const PREFIX = "admin_api:";

/** 分组只影响筛选下拉的排列。 */
const GROUPS: ReadonlyArray<{ title: string; actions: Record<string, string> }> = [
  {
    title: "入群",
    actions: {
      approve_join_request: "通过入群申请",
      reject_join_request: "拒绝入群申请",
      expire_join_request: "入群申请过期",
      "admin_api:approve_join": "通过入群申请",
      "admin_api:reject_join": "拒绝入群申请",
      "admin_api:join_sync": "从 QQ 同步申请",
      "admin_api:join_list_import": "导入入群名单",
      "admin_api:join_list_expiry": "修改名单删除时间",
      "admin_api:join_list_remove": "删除入群名单",
      expire_join_list: "入群名单到期删除",
    },
  },
  {
    title: "处罚与申诉",
    actions: {
      "moderation:warn": "警告",
      "moderation:recall": "撤回消息",
      "moderation:mute": "禁言",
      "moderation:kick": "移出群",
      "moderation:review": "转人工审核",
      "moderation:release": "解除处罚",
      "admin_api:punish_release": "解除处罚",
      "admin_api:punish_mute": "修改禁言时长",
      "admin_api:punish_kick": "移出群",
      "admin_api:punish_blacklist": "拉黑",
      "admin_api:appeal_accept": "通过申诉",
      "admin_api:appeal_reject": "驳回申诉",
      feedback_decide: "处理举报与意见",
      feedback_box: "启用或停用举报与意见箱",
      "blacklist:add:group": "加入本群黑名单",
      "blacklist:add:global": "加入全局黑名单",
      "blacklist:remove:group": "解除本群黑名单",
      "blacklist:remove:global": "解除全局黑名单",
      "blacklist:expire:group": "本群黑名单到期",
      "blacklist:expire:global": "全局黑名单到期",
      "admin_api:blacklist_add": "加入黑名单",
      "admin_api:blacklist_remove": "解除黑名单",
    },
  },
  {
    title: "活动",
    actions: {
      "admin_api:activity_create": "新建活动",
      "admin_api:activity_copy": "复制活动",
      "admin_api:activity_share": "生成活动分享链接",
      "admin_api:activity_update": "修改活动",
      "admin_api:activity_open": "开放报名",
      "admin_api:activity_announce": "发送活动到群",
      "admin_api:activity_close": "结束报名",
      "admin_api:activity_cancel": "取消活动",
      "admin_api:activity_bind": "活动绑定群",
      "admin_api:activity_unbind": "活动解绑群",
      "admin_api:activity_export": "导出活动名单",
      export_activity_registrations: "导出活动名单",
      poll_create: "发起群投票",
      poll_end: "结束群投票",
    },
  },
  {
    title: "收集表",
    actions: {
      form_create: "新建收集表",
      form_update: "修改收集表",
      form_send: "发送收集表到群",
      form_close: "停止收集",
      form_remove: "删除收集表",
      "admin_api:form_export": "导出收集表",
    },
  },
  {
    title: "规则与配置",
    actions: {
      "admin_api:rule_update": "修改群规则",
      "admin_api:rule_keywords": "增删关键词",
      "admin_api:rule_revert": "还原规则改动",
      "admin_api:rule_reset": "恢复默认规则",
      "admin_api:setting_update": "修改配置",
      "admin_api:setting_clear": "恢复默认配置",
      platform_config_set: "修改配置",
      platform_config_clear: "恢复默认配置",
      platform_config_import: "导入配置",
      platform_config_import_problem: "导入配置出错",
      "admin_api:notify_level": "修改通知门槛",
      "admin_api:notify_level_reset": "恢复默认通知门槛",
      "admin_api:notify_test": "发送测试通知",
      "admin_api:alias_set": "设置别名",
      "admin_api:alias_remove": "删除别名",
      "admin_api:faq_create": "新增私信问答",
      "admin_api:faq_update": "修改私信问答",
      "admin_api:faq_remove": "删除私信问答",
      "admin_api:private_menu_enable": "启用私信菜单",
      "admin_api:private_menu_disable": "停用私信菜单",
    },
  },
  {
    title: "数据与运维",
    actions: {
      data_delete: "删除个人数据",
      data_export: "导出个人数据",
      data_migrate: "迁移数据",
      export_audit_records: "导出审计",
      "admin_api:audit_export": "导出审计",
      "admin_api:report_export": "导出报表",
      "admin_api:perm_grant": "授予权限",
      "admin_api:perm_revoke": "撤销权限",
      "permission:expire": "权限到期",
      "admin_api:token_revoke": "撤销登录",
      "admin_api:module_retry": "重试加载模块",
      "admin_api:deploy_rollback": "回滚版本",
      platform_silence: "静默机器人",
      platform_resume: "恢复服务",
      platform_stop: "停机",
      "admin_api:denied": "越权访问",
    },
  },
];

const LABELS = new Map(GROUPS.flatMap((group) => Object.entries(group.actions)));

export function auditActionText(action: string): string {
  return LABELS.get(action) ?? action;
}

/** 筛选下拉的选项，按分组排好；值是后端认的动作码。 */
export const AUDIT_ACTION_OPTIONS = GROUPS.map((group) => ({
  title: group.title,
  options: Object.entries(group.actions).map(([value, label]) => ({
    value,
    label: value.startsWith(PREFIX) && value !== "admin_api:denied" ? `${label}（后台）` : label,
  })),
}));
