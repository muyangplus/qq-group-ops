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
    <PageHead title="私信" sub="管理成员私信机器人时显示的菜单，以及自动回复的常见问题。所有群共用。">
      <RefreshButton v-if="allowed" @click="reload" />
      <template v-if="allowed" #help>
        <p>
          菜单显示在私信输入框上方。点击后仅将指令填入输入框，需手动发送；此为 QQ 平台的限制。
        </p>
        <p>
          成员的消息与问题一致或包含关键词时，机器人会回复对应问答。同时匹配多条时，关键词较长的优先；无法区分时列出选项供成员选择。
        </p>
        <p>仅按文字匹配，不使用 AI，也不保存提问内容。未匹配时不回复。</p>
        <p>
          仅在私信中回复，群内不回应成员。成员也可发送 <code>/faq</code> 查看全部问答。回答支持 Markdown，例如加粗和链接。
        </p>
      </template>
    </PageHead>

    <p v-if="!allowed" class="panel placeholder">需要全局超管（240）</p>
    <template v-else>
      <MenuPanel ref="menuPanel" />
      <FaqPanel ref="faqPanel" />
    </template>
  </section>
</template>
