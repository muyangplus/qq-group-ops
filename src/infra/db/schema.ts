export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS audit_records (
  record_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  target_user_id TEXT,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_records_group_id_idx
  ON audit_records (group_id, created_at DESC);

CREATE TABLE IF NOT EXISTS join_requests (
  request_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  reviewed_at TIMESTAMPTZ,
  reviewer_id TEXT
);

CREATE INDEX IF NOT EXISTS join_requests_group_status_idx
  ON join_requests (group_id, status, created_at);

CREATE TABLE IF NOT EXISTS group_configs (
  group_id TEXT PRIMARY KEY,
  enabled BOOLEAN,
  join_audit_enabled BOOLEAN,
  auto_approve_join BOOLEAN,
  word_filter_enabled BOOLEAN,
  export_enabled BOOLEAN,
  raw_message_retention_days INTEGER,
  mute_duration_seconds INTEGER,
  warning_message TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_keywords (
  group_id TEXT NOT NULL,
  keyword TEXT NOT NULL,
  PRIMARY KEY (group_id, keyword)
);

CREATE TABLE IF NOT EXISTS group_settings (
  group_id TEXT NOT NULL,
  setting_key TEXT NOT NULL,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, setting_key)
);

-- 平台级热配置（全局超管可在运行时改）：覆盖 .env 的默认值，改完立即生效。
CREATE TABLE IF NOT EXISTS platform_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS identity_bindings (
  kind TEXT NOT NULL CHECK (kind IN ('user', 'group')),
  official_id TEXT NOT NULL,
  external_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (kind, official_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS identity_bindings_kind_external_idx
  ON identity_bindings (kind, external_id);

CREATE TABLE IF NOT EXISTS permission_grants (
  scope TEXT NOT NULL CHECK (scope IN ('super_admin', 'group_admin', 'moderator')),
  group_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  PRIMARY KEY (scope, group_id, user_id)
);

CREATE TABLE IF NOT EXISTS notification_subscriptions (
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, scope)
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  group_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (group_id, request_id, user_id)
);

CREATE INDEX IF NOT EXISTS notification_deliveries_created_idx
  ON notification_deliveries (created_at);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  student_id TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL DEFAULT '',
  college TEXT NOT NULL DEFAULT '',
  year TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- QQ 昵称与头像地址：从官方事件里顺带记下，只给管理后台展示；久未出现的按审计保留期清理。
CREATE TABLE IF NOT EXISTS user_public_profiles (
  user_id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  seen_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS short_codes (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('user', 'group', 'join_request')),
  target_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (kind, target_id)
);

-- 班级/学院/专业别名表：把习惯写法映射到班级库里的规范名（全局生效，人工维护）。
CREATE TABLE IF NOT EXISTS class_aliases (
  alias TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('class', 'college', 'major')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 私信常见问答：平台超管在后台写，所有群共用；keywords 是 JSON 字符串数组。
CREATE TABLE IF NOT EXISTS private_faqs (
  faq_id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '[]',
  answer TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS group_message_modes (
  group_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('all', 'at_only')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 私信「首次交互推一次主菜单」的去重记录：正式启动入库，dev 启动只记内存。
CREATE TABLE IF NOT EXISTS menu_deliveries (
  user_id TEXT PRIMARY KEY,
  pushed_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS activities (
  activity_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_by TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  capacity INTEGER,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS activities_group_id_idx
  ON activities (group_id, created_at ASC);

CREATE TABLE IF NOT EXISTS activity_registrations (
  registration_id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES activities (activity_id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (activity_id, user_id)
);

CREATE INDEX IF NOT EXISTS activity_registrations_activity_idx
  ON activity_registrations (activity_id, created_at ASC);

CREATE TABLE IF NOT EXISTS activity_details (
  activity_id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  group_number TEXT NOT NULL DEFAULT '',
  links TEXT NOT NULL DEFAULT '[]',
  allow_colleges TEXT NOT NULL DEFAULT '[]',
  deny_colleges TEXT NOT NULL DEFAULT '[]',
  allow_years TEXT NOT NULL DEFAULT '[]',
  deny_years TEXT NOT NULL DEFAULT '[]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 活动候补名单：名额满了之后按报名顺序排队，有人取消时自动递补第一位。
CREATE TABLE IF NOT EXISTS activity_waitlist (
  activity_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (activity_id, user_id)
);

CREATE INDEX IF NOT EXISTS activity_waitlist_activity_idx
  ON activity_waitlist (activity_id, created_at ASC);

-- 报名附加问题的答案（JSON：[{question, answer}]）；正式报名和候补共用，取消报名时删除。
CREATE TABLE IF NOT EXISTS activity_answers (
  activity_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  answers TEXT NOT NULL DEFAULT '[]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (activity_id, user_id)
);

-- 群投票：选项存 JSON 数组，选票用下标指向它；每人每个投票一行，改选时覆盖。
CREATE TABLE IF NOT EXISTS polls (
  code TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  title TEXT NOT NULL,
  options TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS poll_votes (
  poll_code TEXT NOT NULL,
  user_id TEXT NOT NULL,
  option_index INTEGER NOT NULL,
  voted_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (poll_code, user_id)
);

-- 信息收集表：题目存 JSON 数组；每人每张表一份填写内容（JSON：[{question, answer}]），重填时覆盖。
CREATE TABLE IF NOT EXISTS collect_forms (
  code TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  title TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  questions TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS collect_form_submissions (
  form_code TEXT NOT NULL,
  user_id TEXT NOT NULL,
  answers TEXT NOT NULL DEFAULT '[]',
  submitted_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (form_code, user_id)
);

-- 举报和意见：kind 为 report / suggestion，status 为 pending / done / dismissed；
-- target_qq 由提交人自己填，target_user_id 是提交时它绑定的人。
CREATE TABLE IF NOT EXISTS feedback_tickets (
  code TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_qq TEXT NOT NULL DEFAULT '',
  target_user_id TEXT,
  content TEXT NOT NULL,
  status TEXT NOT NULL,
  handler_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  handled_at TIMESTAMPTZ
);

-- 群成员进出：kind 为 join / leave / removed（removed = 机器人移出的）。
CREATE TABLE IF NOT EXISTS group_member_changes (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (group_id, user_id, at, kind)
);

-- 入群名单：一个群一行，entries 是 [姓名, 班级] 的 JSON 数组；过了 delete_at 就删。
CREATE TABLE IF NOT EXISTS join_lists (
  group_id TEXT PRIMARY KEY,
  entries TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL,
  delete_at TIMESTAMPTZ NOT NULL
);

-- 群规则的改动记录：fields 是 JSON，每个字段改动前后的值（含关键词原文，只给后台看）。
CREATE TABLE IF NOT EXISTS rule_changes (
  change_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  fields TEXT NOT NULL,
  revert_of TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL
);

-- 活动扩展设置（键值）：@全体、私信通知发起人、报名截止时间等；
-- 用独立键值表承载新增项，避免对老表做 ALTER（与 group_settings 同一套经验）。
CREATE TABLE IF NOT EXISTS activity_settings (
  activity_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (activity_id, key)
);

-- 按群订阅「新活动通知」：只推送订阅者
CREATE TABLE IF NOT EXISTS activity_subscriptions (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (group_id, user_id)
);

-- 活动通知去重 + 每人每日计数
CREATE TABLE IF NOT EXISTS activity_notifications (
  activity_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  -- kind: published | changed | cancelled | promoted | full
  -- 满员广播（full）也复用本表去重：user_id 写 group:<群ID> 伪接收者，每个群一次。
  kind TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (activity_id, user_id, kind)
);

CREATE INDEX IF NOT EXISTS activity_notifications_user_idx
  ON activity_notifications (user_id, created_at DESC);

-- 活动绑定群（§B4）：一个活动可绑定多个群，发布与满员广播都打到全部绑定群。
-- activities.group_id 仍是「归属群」（创建地 / 权限依据），绑定关系是发布目标集合。
CREATE TABLE IF NOT EXISTS activity_groups (
  activity_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (activity_id, group_id)
);

CREATE INDEX IF NOT EXISTS activity_groups_group_idx
  ON activity_groups (group_id, created_at ASC);

-- §A5 黑名单：scope=group 只影响该群；scope=global 影响机器人**所有已绑定群**（group_id 存空串）。
-- 入群审批会以**最高优先级**查询本表：命中即拒绝，先于 joinDecision / 名单筛选 / 班级姓名等规则。
CREATE TABLE IF NOT EXISTS blacklist_entries (
  scope TEXT NOT NULL CHECK (scope IN ('group', 'global')),
  group_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ,
  PRIMARY KEY (scope, group_id, user_id)
);

CREATE INDEX IF NOT EXISTS blacklist_entries_user_idx
  ON blacklist_entries (user_id, created_at DESC);

-- §B7 处罚记录：一次关键词处罚的完整档案（命中规则 / 实际动作 / 消息 id），
-- 供「撤回后通知」私信卡片与申诉卡片在其上**直接调整处罚**（解除 / 改禁言时长 / 踢出 / 拉黑）。
-- record_id 是 6 位随机短码（形如 #A1B2C3），不复用 short_codes 表，避免老库 kind CHECK 限制。
-- message_excerpt 是**可选**的消息原文（单行截断），只有本群 RAW_MESSAGE_RETENTION_DAYS > 0
-- 时才写入、到期由 RetentionService 清空；为 '' 时卡片显示「（未保留原文）」。
-- 与审计一致：**默认不保存消息原文**（隐私优先）。
CREATE TABLE IF NOT EXISTS punishment_records (
  record_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'keyword',
  rule_reason TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  message_excerpt TEXT NOT NULL DEFAULT '',
  actions TEXT NOT NULL DEFAULT '{}',
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS punishment_records_group_idx
  ON punishment_records (group_id, created_at DESC);

CREATE INDEX IF NOT EXISTS punishment_records_user_idx
  ON punishment_records (user_id, created_at DESC);

-- §B8 申诉记录：当事人对某条处罚提出申诉，审核员在私信卡片上直接处理。
CREATE TABLE IF NOT EXISTS appeal_records (
  appeal_id TEXT PRIMARY KEY,
  punishment_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer_id TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS appeal_records_punishment_idx
  ON appeal_records (punishment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS appeal_records_user_idx
  ON appeal_records (user_id, created_at DESC);

-- 管理 API 的一次性登录令牌（E1 · 认证方案 B2）：
-- 签发方是机器人进程或 pnpm admin:token（CLI），兑换方是独立的管理 API 进程，
-- 三个进程内存互不可见，所以令牌必须落库；**只存 sha256**，明文只在签发时返回一次。
-- 兑换成功即写 used_at（一次性），过期行由 issue / redeem 顺手清理。
CREATE TABLE IF NOT EXISTS admin_api_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS admin_api_tokens_expires_idx
  ON admin_api_tokens (expires_at);
`.trim();
