<script setup lang="ts">
import type { AdminApiDeparture } from "@/api/admin";
import { formatAgo, formatDateTime } from "@/lib/format";

/** 「曾离开本群」：分不清是自己退的还是被移出时，如实写在提示里。 */
defineProps<{ left: AdminApiDeparture | undefined }>();
</script>

<template>
  <span
    v-if="left"
    class="badge warning"
    :title="
      left.byBot
        ? `${formatDateTime(left.at)} 被机器人移出`
        : `${formatDateTime(left.at)} 离开；QQ 未提供是主动退群还是被移出`
    "
  >
    {{ left.byBot ? "曾被机器人移出" : "曾离开本群" }}（{{ formatAgo(left.at) }}）
  </span>
</template>
