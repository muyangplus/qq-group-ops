<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiPermissionGrantsView,
  type AdminApiPermissionRoleList,
} from "@/api/admin";
import EntityLabel from "@/components/EntityLabel.vue";
import ExpirySelect from "@/components/ExpirySelect.vue";
import GroupSelect from "@/components/GroupSelect.vue";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useTask } from "@/composables/useTask";
import { entityLabel } from "@/lib/entity";
import { expiryTermText, expiryText } from "@/lib/expiry";
import { useSessionStore } from "@/stores/session";

/**
 * 权限授予 / 撤销（P3，`/perm` 的管理面）。
 *
 * 口径（docs/DECISIONS.md 的 ADR-0060）：
 * - 门槛是**平台超管 240**（与指令层 `/perm` 一致）—— 这是「权限的权限」，没有第二档；
 * - 与 `/perm` 同一个 `PermissionService`：不能撤掉最后一个超级管理员等护栏照旧；
 * - 新增一条管理面护栏：**不能撤销自己的全局超管**（点一下就把自己锁死，没有回滚入口）；
 * - 每条写都写 `admin_api:perm_grant` / `admin_api:perm_revoke` 审计，
 *   并且界面**必须二次确认**、把「改完谁失去了什么」写清楚。
 */
const session = useSessionStore();

const ROLE_OPTIONS = [
  { role: "super", label: "全局超管", needsGroup: false },
  { role: "group_super", label: "本群超管", needsGroup: true },
  { role: "group_admin", label: "群管理员", needsGroup: true },
  { role: "moderator", label: "审核员", needsGroup: true },
];

const view = ref<AdminApiPermissionGrantsView | null>(null);
const error = ref("");
const notice = ref("");
const groupFilter = ref("");
const role = ref("group_admin");
const target = ref("");
/** 授予多久；`undefined` = 永久。全局超管只能是永久。 */
const days = ref<number | null | undefined>(undefined);
/** 待确认的动作（弹窗期间保持，确认后才发请求）。 */
const pending = ref<{ action: "grant" | "revoke" } | null>(null);

const { pending: loading, run: runLoad } = useTask((text) => {
  error.value = text;
});
const { pending: saving, run: runSave } = useTask((text) => {
  error.value = text;
});

const allowed = computed(() => session.isSuperAdmin);
/** 群下拉来自服务端的「有授权的群」，不是登录者自己的群。 */
const grantedGroups = computed(() =>
  (view.value?.groups ?? []).map((item) => item.groupId),
);
const needsGroup = computed(
  () => ROLE_OPTIONS.find((option) => option.role === role.value)?.needsGroup ?? true,
);
const selectedRoleLabel = computed(
  () => ROLE_OPTIONS.find((option) => option.role === role.value)?.label ?? role.value,
);
const targetLabel = computed(() => target.value.trim() || "（填 openid 或 QQ号）");
const scopeLabel = computed(() =>
  needsGroup.value ? session.groupLabelIn(groupFilter.value) : "全局",
);

async function load(): Promise<void> {
  if (!allowed.value) {
    return;
  }
  await runLoad(async () => {
    const result = await fetchGrants();
    // 第一次拿到列表时自动选第一个有授权的群（超管大部分时候是在管群）
    if (groupFilter.value.length === 0 && result.groups[0]) {
      groupFilter.value = result.groups[0].groupId;
      await fetchGrants();
    }
    error.value = "";
  });
}

async function fetchGrants(): Promise<AdminApiPermissionGrantsView> {
  const result = await adminApi.permissions(
    groupFilter.value.length > 0 ? { group: groupFilter.value } : {},
  );
  view.value = result;
  return result;
}

onMounted(load);

function roleListOf(roleName: string): AdminApiPermissionRoleList | undefined {
  if (roleName === "super") {
    return view.value?.global.find((item) => item.role === "super");
  }
  return view.value?.group?.roles.find((item) => item.role === roleName);
}

/** 确认弹窗里要写清楚的后果（改完这个人会多 / 少什么）。 */
const confirmText = computed(() => {
  const action = pending.value?.action;
  if (!action) {
    return "";
  }
  return action === "grant"
    ? `授予后，${targetLabel.value} 会获得「${selectedRoleLabel.value}」（${scopeLabel.value}）${
        needsGroup.value ? `，${expiryTermText(days.value)}` : ""
      }。`
    : `撤销后，${targetLabel.value} 会失去「${selectedRoleLabel.value}」（${scopeLabel.value}）。${
        role.value === "super"
          ? "注意：撤销全局超管会立即失去管理后台的全部权限。"
          : ""
      }`;
});

function ask(action: "grant" | "revoke"): void {
  notice.value = "";
  error.value = "";
  if (needsGroup.value && groupFilter.value.length === 0) {
    error.value = "设置群角色前请选择一个群。";
    return;
  }
  if (target.value.trim().length === 0) {
    error.value = "请填写目标用户的 openid 或 QQ号。";
    return;
  }
  if (action === "grant" && needsGroup.value && days.value === null) {
    error.value = "期限必须为 1 到 3650 之间的整数天。";
    return;
  }
  pending.value = { action };
}

async function confirm(): Promise<void> {
  const action = pending.value?.action;
  pending.value = null;
  if (!action) {
    return;
  }
  await runSave(async () => {
    const result = await adminApi.setPermission({
      action,
      role: role.value,
      ...(needsGroup.value ? { group: groupFilter.value } : {}),
      userId: target.value.trim(),
      ...(action === "grant" && needsGroup.value ? { days: days.value ?? undefined } : {}),
    });
    notice.value = result.message;
    target.value = "";
    await load();
  });
}
</script>

<template>
  <section>
    <PageHead title="权限" sub="管理超管、群管理员和审核员。每次修改均会记入审计。">
      <template v-if="allowed">
        <GroupSelect
          id="perm-group"
          v-model="groupFilter"
          :remember="false"
          :group-ids="grantedGroups"
          empty-label="仅显示全局超管"
          @change="load"
        />
        <RefreshButton :busy="loading" @click="load" />
      </template>
      <template v-if="allowed" #help>
        <p>与机器人中的 <code>/perm</code> 使用同一份数据，仅全局超管（240）可修改。</p>
        <p>不能撤销自己的全局超管权限，也不能撤销最后一个全局超管，以避免无人可管理。</p>
      </template>
    </PageHead>

    <p v-if="!allowed" class="panel placeholder">查看此页面需要全局超管（240）权限。</p>

    <template v-else>
      <PageFeedback
        :error="error"
        :notice="notice"
        :loading="loading"
        :empty="view === null"
      />

      <section class="panel pad">
        <h2 class="panel-title">授予或撤销</h2>
        <div class="filters change">
          <span class="field grow">
            <label for="perm-target">用户</label>
            <input id="perm-target" v-model="target" placeholder="QQ号或 openid" />
          </span>
          <span class="field">
            <label for="perm-role">角色</label>
            <select id="perm-role" v-model="role">
              <option v-for="option in ROLE_OPTIONS" :key="option.role" :value="option.role">
                {{ option.label }}
              </option>
            </select>
          </span>
          <ExpirySelect v-if="needsGroup" id="perm-days" v-model="days" label="期限" />
          <span class="inline-flex items-center gap-3">
            <button type="button" :disabled="saving" @click="ask('grant')">授予</button>
            <button type="button" class="link danger" :disabled="saving" @click="ask('revoke')">
              撤销
            </button>
          </span>
        </div>
        <p class="muted-text">
          <template v-if="!needsGroup">对所有群生效。</template>
          <template v-else-if="groupFilter">
            仅对群 {{ scopeLabel }} 生效。对已有该角色的成员再次授予，将更新为新的期限。
          </template>
          <template v-else>设置群角色前，请在右上角选择一个群。</template>
        </p>
      </section>

      <div v-if="view" class="panel pad">
        <dl class="roles">
          <dt>全局超管</dt>
          <dd>
            <ul class="chips members">
              <li v-for="member in roleListOf('super')?.members ?? []" :key="member.userId">
                <EntityLabel avatar :entity="member.user" :fallback="member.userId" />
              </li>
            </ul>
          </dd>
          <template v-if="view.group">
            <template v-for="list in view.group.roles" :key="list.role">
              <dt>
                {{ list.roleLabel }}
                <span class="muted-text">群 {{ entityLabel(view.group.group, groupFilter) }}</span>
              </dt>
              <dd>
                <span v-if="list.members.length === 0" class="hint">暂无成员</span>
                <ul v-else class="chips members">
                  <li v-for="member in list.members" :key="member.userId">
                    <EntityLabel avatar :entity="member.user" :fallback="member.userId" />
                    <span v-if="member.expiresAt" class="muted-text ml-2">
                      {{ expiryText(member.expiresAt) }}
                    </span>
                  </li>
                </ul>
              </dd>
            </template>
          </template>
        </dl>
      </div>
    </template>

    <ModalDialog
      :open="pending !== null"
      :title="pending?.action === 'revoke' ? '撤销该角色？' : '授予该角色？'"
      :confirm-text="pending?.action === 'revoke' ? '确认撤销' : '确认授予'"
      :danger="pending?.action === 'revoke'"
      :busy="saving"
      @close="pending = null"
      @confirm="confirm"
    >
      <p>{{ confirmText }}</p>
    </ModalDialog>
  </section>
</template>

<style scoped>
.change {
  margin: 10px 0 8px;
}

.grow {
  flex: 0 1 320px;
}

.roles {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr);
  gap: 16px 20px;
  margin: 0;
}

.roles dt {
  font-weight: 600;
}

.roles dt .muted-text {
  display: block;
  font-weight: 400;
}

.roles dd {
  margin: 0;
}

.members {
  gap: 6px 20px;
  margin: 0;
}

@media (max-width: 860px) {
  .roles {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }

  .roles dd {
    margin-bottom: 12px;
  }
}
</style>
