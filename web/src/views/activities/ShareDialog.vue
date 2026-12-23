<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { adminApi, type AdminApiActivityItem, type AdminApiActivityShareResult } from "@/api/admin";
import ModalDialog from "@/components/ModalDialog.vue";
import PageFeedback from "@/components/PageFeedback.vue";
import { useTask } from "@/composables/useTask";
import { qrDataUrl, qrPoster } from "@/views/activities/shareImage";

/** 活动分享链接和二维码：打开时向 QQ 要一条链接，二维码在本页画。 */
const props = defineProps<{ item: AdminApiActivityItem | null }>();
const emit = defineEmits<{ close: [] }>();

const share = ref<AdminApiActivityShareResult | null>(null);
const error = ref("");
const copied = ref(false);
const { pending, run } = useTask((text) => {
  error.value = text;
});

watch(
  () => props.item,
  async (item) => {
    share.value = null;
    error.value = "";
    copied.value = false;
    if (item === null) {
      return;
    }
    await run(async () => {
      const result = await adminApi.shareActivity(item.code);
      // 等的时候可能已经关掉、换了一个活动
      if (props.item?.code === item.code) {
        share.value = result;
      }
    });
  },
);

const qr = computed(() => (share.value ? qrDataUrl(share.value.url) : ""));

async function copyLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(share.value?.url ?? "");
    copied.value = true;
  } catch {
    error.value = "浏览器不让复制，请选中链接手动复制。";
  }
}

async function download(): Promise<void> {
  const current = share.value;
  if (!current) {
    return;
  }
  try {
    const href = URL.createObjectURL(await qrPoster(current.url, current.title, current.code));
    const link = document.createElement("a");
    link.href = href;
    link.download = `activity-${current.code}-qr.png`;
    link.click();
    // 立刻收回的话，有的浏览器还没开始下载
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}
</script>

<template>
  <ModalDialog
    :open="item !== null"
    title="分享活动"
    confirm-text="关闭"
    confirm-only
    @close="emit('close')"
    @confirm="emit('close')"
  >
    <PageFeedback :error="error" :loading="pending" :empty="pending" />
    <template v-if="share">
      <p v-if="share.status !== 'open'" class="hint">
        活动现在没有开放报名，扫码的人只会收到一句说明。开放后再发出去。
      </p>
      <img class="qr" :src="qr" :alt="`「${share.title}」的二维码`" />
      <input
        class="share-url"
        aria-label="分享链接"
        readonly
        :value="share.url"
        @focus="($event.target as HTMLInputElement).select()"
      />
      <div class="actions">
        <button type="button" @click="download">下载二维码图片</button>
        <button type="button" class="link" @click="copyLink">
          {{ copied ? "已复制" : "复制链接" }}
        </button>
      </div>
      <p class="hint">
        扫码或打开链接，加机器人为好友后会收到活动卡，不在群里的人也能报名。
        已经是机器人好友的人可能收不到，让他们私信机器人发
        <code>/activity #{{ share.code }}</code>。
      </p>
    </template>
  </ModalDialog>
</template>

<style scoped>
/* 二维码要白底黑格，深色外观下也不变 */
.qr {
  display: block;
  width: min(240px, 100%);
  margin: 0 auto;
  border-radius: var(--radius-control);
  background: #fff;
}

.share-url {
  width: 100%;
}
</style>
