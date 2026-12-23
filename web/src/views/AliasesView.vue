<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  adminApi,
  type AdminApiAliasItem,
  type AdminApiAliasResult,
} from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useTask } from "@/composables/useTask";
import { useSessionStore } from "@/stores/session";

/**
 * 别名表（平台超管 240）。
 *
 * 别名 = 「习惯写法 → 班级库里的规范名」，用在两个地方：
 * - `/rules` 的班级 / 学院匹配（`joinRequireClass`、`allowColleges` / `denyColleges` 等）；
 * - `/profile` 解析（用户填的班级 / 学院先按别名展开，再拿规范名去班级库匹配）。
 *
 * 两条硬口径：
 * - **类型（班级 / 学院 / 专业）不需要人选**：服务端拿目标去班级库里查，命中什么就是什么；
 * - 写操作只给**平台超管 240**；非超管页面只显示一句说明、**连请求都不发**
 *   （照 `StatusView.vue` 的写法：服务端也会 403，前端不拿它当权限开关）。
 *
 * 「别名表为空」有两种常见原因，页面要一起说清：真的没配过，或者**班级库没加载**
 * （`data/class-index.json` 缺失 → 保存时报「班级库未加载」，要先在服务器跑 `pnpm class:index`）。
 */
const session = useSessionStore();

const allowed = computed(() => session.isSuperAdmin);

const aliases = ref<AdminApiAliasItem[]>([]);
const error = ref("");
/** 写操作回执（后端已经用「别名 X → Y（类型）」这种中文，直接显示）。 */
const notice = ref("");
/** 回执是成功还是失败：删除一个本来就不存在的别名时后端回 `ok=false`，别用绿色显示。 */
const noticeOk = ref(true);

/** 新增 / 覆盖表单；`overwriteConfirming` 只在「这个别名已经存在」时开二次确认。 */
const alias = ref("");
const target = ref("");
const overwriteConfirming = ref(false);

/** 正在二次确认删除的那条（`null` = 没有弹窗）。 */
const removeTarget = ref<AdminApiAliasItem | null>(null);

function fail(text: string): void {
  error.value = text;
}

const { pending: loading, run: runLoad } = useTask(fail);
const { pending: submitting, run: runSave } = useTask(fail);
const { pending: removeBusy, run: runRemove } = useTask(fail);

/** 类型码 → 人话；服务端将来加了新类型也不会显示成空白。 */
const KIND_LABELS: Record<string, string> = {
  class: "班级",
  college: "学院",
  major: "专业",
};

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

/** 别名是「忽略空白匹配」的（服务端 `compactText`），所以判重也按去空白后的写法比。 */
function compactText(text: string): string {
  return text.replace(/\s+/g, "");
}

/** 表单里这个别名是否已经存在（存在 = 提交是「覆盖」，要二次确认）。 */
const existing = computed((): AdminApiAliasItem | null => {
  const key = compactText(alias.value.trim());
  if (key === "") {
    return null;
  }
  return aliases.value.find((entry) => compactText(entry.alias) === key) ?? null;
});

const canSubmit = computed(
  (): boolean =>
    alias.value.trim() !== "" &&
    target.value.trim() !== "" &&
    target.value.trim() !== alias.value.trim(),
);

async function load(): Promise<void> {
  // 非超管不发请求：这是平台级数据，服务端本来就只给 240
  if (!allowed.value) {
    return;
  }
  await runLoad(async () => {
    aliases.value = (await adminApi.aliases()).aliases;
    error.value = "";
  });
}

onMounted(load);

/** 提交前分流：新别名直接写，已存在的走「覆盖」二次确认（避免手滑改掉现有映射）。 */
function submit(): void {
  if (!canSubmit.value || submitting.value || !allowed.value) {
    return;
  }
  notice.value = "";
  if (existing.value) {
    overwriteConfirming.value = true;
    return;
  }
  void save();
}

/**
 * 写操作的回执带着**整张新表**：直接替换，不用再拉一次。
 * 删除时不管有没有删掉（`ok=false` = 本来就不存在），也都以它为准。
 */
function applyResult(result: AdminApiAliasResult): void {
  notice.value = result.message;
  noticeOk.value = result.ok;
  aliases.value = result.aliases;
  error.value = "";
}

async function save(): Promise<void> {
  await runSave(async () => {
    applyResult(await adminApi.setAlias(alias.value.trim(), target.value.trim()));
    overwriteConfirming.value = false;
    alias.value = "";
    target.value = "";
  });
}

function openRemove(entry: AdminApiAliasItem): void {
  notice.value = "";
  removeTarget.value = entry;
}

async function confirmRemove(): Promise<void> {
  const entry = removeTarget.value;
  if (entry === null) {
    return;
  }
  await runRemove(async () => {
    applyResult(await adminApi.removeAlias(entry.alias));
    removeTarget.value = null;
  });
}
</script>

<template>
  <section>
    <PageHead title="别名" sub="把同学常用的简称对应到正式的班级、学院、专业名，所有群通用。">
      <RefreshButton v-if="allowed" :busy="loading" @click="load" />
      <template v-if="allowed" #help>
        <p>
          群规则里的班级、学院限制和 <code>/profile</code> 填资料时都会用到：先按别名换成正式名，再去班级库里找。
          匹配不看空格，长的别名优先。
        </p>
        <p>是班级、学院还是专业，按班级库自动判断。正式名必须在班级库里，不然存不进去。</p>
        <p>
          提示「班级库未加载」时，先在服务器上运行 <code>pnpm class:index</code>
          生成班级库，再重启机器人。
        </p>
      </template>
    </PageHead>

    <p v-if="!allowed" class="panel placeholder">需要平台超管（240）</p>
    <template v-else>
      <!-- `ok=false`（例如删一个本来就不存在的别名）按错误色显示，别当成成功 -->
      <p v-if="notice" :class="noticeOk ? 'ok' : 'error'" role="status">{{ notice }}</p>

      <section class="panel pad">
        <h2 class="panel-title">加一个别名</h2>
        <form class="filters add" @submit.prevent="submit">
          <span class="field">
            <label for="alias-name">别名</label>
            <input
              id="alias-name"
              v-model="alias"
              type="text"
              maxlength="40"
              placeholder="例如：计科"
              :disabled="submitting"
            />
          </span>
          <span class="field grow">
            <label for="alias-target">正式名</label>
            <input
              id="alias-target"
              v-model="target"
              type="text"
              placeholder="例如：计算机科学与技术"
              :disabled="submitting"
            />
          </span>
          <button type="submit" :disabled="!canSubmit || submitting">
            {{ existing ? "覆盖" : "新增" }}
          </button>
        </form>
        <p v-if="existing" class="muted-text">
          「{{ existing.alias }}」已经对应「{{ existing.target }}」（{{ kindLabel(existing.kind) }}），提交会覆盖它。
        </p>
      </section>

      <PageFeedback
        :error="error"
        :loading="loading"
        :empty="aliases.length === 0"
        empty-text="还没有配过别名。"
      />

      <template v-if="aliases.length > 0">
        <h2 class="section-title">
          已有别名 <span class="hint">{{ aliases.length }} 个</span>
        </h2>
        <div class="table-wrap fold">
          <table class="table cards">
            <thead>
              <tr>
                <th>别名</th>
                <th>正式名</th>
                <th>类型</th>
                <th class="end">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="entry in aliases" :key="entry.alias">
                <td data-label="别名" class="strong">{{ entry.alias }}</td>
                <td data-label="正式名">{{ entry.target }}</td>
                <td data-label="类型">{{ kindLabel(entry.kind) }}</td>
                <td class="ops">
                  <div class="row-actions">
                    <button
                      type="button"
                      class="link danger"
                      :disabled="removeBusy"
                      @click="openRemove(entry)"
                    >
                      删除
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>

    <!-- 覆盖已有别名：说清楚旧的映射会被换掉 -->
    <ModalDialog
      :open="overwriteConfirming"
      title="覆盖已有别名？"
      :busy="submitting"
      :error="error"
      confirm-text="确认覆盖"
      @close="overwriteConfirming = false"
      @confirm="save"
    >
      <p v-if="existing">
        「{{ existing.alias }}」现在对应「{{ existing.target }}」（{{
          kindLabel(existing.kind)
        }}），会改成「{{ target.trim() }}」。
      </p>
    </ModalDialog>

    <!-- 删除：不可逆，二次确认 -->
    <ModalDialog
      :open="removeTarget !== null"
      title="删除别名？"
      danger
      :busy="removeBusy"
      :error="error"
      confirm-text="确认删除"
      @close="removeTarget = null"
      @confirm="confirmRemove"
    >
      <p v-if="removeTarget">
        删掉后，「{{ removeTarget.alias }}」不再当作「{{ removeTarget.target }}」，填这个写法的人会匹配不上。
      </p>
    </ModalDialog>
  </section>
</template>

<style scoped>
.add {
  margin: 10px 0 0;
}

.grow {
  flex: 1 1 240px;
}
</style>
