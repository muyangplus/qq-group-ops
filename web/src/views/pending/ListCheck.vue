<script setup lang="ts">
import type { AdminApiJoinListCheck } from "@/api/admin";

/** 和本群名单核对的结果；没有名单时不显示。 */
defineProps<{ check: AdminApiJoinListCheck | undefined }>();

const TEXT: Record<AdminApiJoinListCheck["outcome"], { label: string; title: string }> = {
  matched: { label: "和名单对得上", title: "只核对了填写的内容，不能证明是本人" },
  class_mismatch: { label: "名单：班级对不上", title: "姓名在本群名单里，但填写的班级对不上" },
  class_unknown: { label: "名单：没认出班级", title: "姓名在本群名单里，但没认出填写的班级" },
  not_found: { label: "不在名单里", title: "本群名单里没有这个姓名" },
  unreadable: { label: "名单：没认出姓名", title: "没认出姓名，没法和本群名单核对" },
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
