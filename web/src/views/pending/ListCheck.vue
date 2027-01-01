<script setup lang="ts">
import type { AdminApiJoinListCheck } from "@/api/admin";

/** 和本群名单核对的结果；没有名单时不显示。 */
defineProps<{ check: AdminApiJoinListCheck | undefined }>();

const TEXT: Record<AdminApiJoinListCheck["outcome"], { label: string; title: string }> = {
  matched: { label: "与名单一致", title: "仅核对填写内容，不能证明为本人" },
  class_mismatch: { label: "名单：班级不一致", title: "姓名列本群名单中，但填写的班级不一致" },
  class_unknown: { label: "名单：班级未识别", title: "姓名列本群名单中，但无法识别填写的班级" },
  not_found: { label: "不在名单中", title: "本群名单中没有这个姓名" },
  unreadable: { label: "名单：姓名未识别", title: "未识别到姓名，无法与本群名单核对" },
};
</script>

<template>
  <span
    v-if="check"
    class="badge"
    :class="check.outcome === 'matched' ? 'ok' : 'warning'"
    :title="TEXT[check.outcome].title"
  >
    {{ TEXT[check.outcome].label }}{{ check.sameName ? "（有重名）" : "" }}
  </span>
</template>
