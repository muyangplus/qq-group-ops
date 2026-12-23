<script setup lang="ts">
import { computed, useTemplateRef } from "vue";

import PageHead from "@/components/PageHead.vue";
import RefreshButton from "@/components/RefreshButton.vue";
import { useSessionStore } from "@/stores/session";
import MenuPanel from "@/views/private/MenuPanel.vue";
import FaqPanel from "@/views/private/FaqPanel.vue";

/** 私信（平台超管 240）：成员私聊机器人时看到什么。非超管不发请求。 */
const session = useSessionStore();
const allowed = computed(() => session.isSuperAdmin);
const menuPanel = useTemplateRef<InstanceType<typeof MenuPanel>>("menuPanel");
const faqPanel = useTemplateRef<InstanceType<typeof FaqPanel>>("faqPanel");

function reload(): void {
  void menuPanel.value?.load();
  void faqPanel.value?.load();
}
</script>

<template>
  <section>
    <PageHead title="私信" sub="成员私聊机器人时看到的菜单，和自动回答的常见问题。所有群共用一份。">
      <RefreshButton v-if="allowed" @click="reload" />
      <template v-if="allowed" #help>
        <p>
          菜单显示在私信输入框上方。点了只是把指令填进输入框，要自己按发送；这是 QQ 的规定。
        </p>
        <p>
          成员的话和问题一样，或者提到了关键词，就回答那一条。同时提到几条时，关键词更长的优先；
          分不出来就列出来让对方选。
        </p>
        <p>只按文字匹配，不用 AI，也不保存成员问了什么。没有匹配的不回复。</p>
        <p>
          只在私信里回答，群里不回应成员。成员也可以发 <code>/faq</code> 看全部问答。
          回答里能用 Markdown，例如加粗和链接。
        </p>
      </template>
    </PageHead>

    <p v-if="!allowed" class="panel placeholder">需要平台超管（240）</p>
    <template v-else>
      <MenuPanel ref="menuPanel" />
      <FaqPanel ref="faqPanel" />
    </template>
  </section>
</template>
