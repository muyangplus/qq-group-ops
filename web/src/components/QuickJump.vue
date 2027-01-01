<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { useRouter, type RouteLocationRaw } from "vue-router";

import AppIcon, { type IconName } from "@/components/AppIcon.vue";

/**
 * 快速跳转：写几个字就到那一页，写 QQ号或昵称就去查这个人。Ctrl K（苹果电脑 ⌘ K）随时能开。
 *
 * 菜单有二十来项，记得要做什么、不记得在哪页时用它；`words` 是人们会用的别的叫法。
 */
export interface JumpTarget {
  icon: IconName;
  label: string;
  /** 属于哪一组，写在右边。 */
  group: string;
  to: RouteLocationRaw;
  words?: string;
}

const props = defineProps<{ targets: JumpTarget[] }>();

const router = useRouter();
const dialog = useTemplateRef<HTMLDialogElement>("dialog");
const list = useTemplateRef<HTMLElement>("list");
const text = ref("");
const index = ref(0);

const results = computed((): JumpTarget[] => {
  const query = text.value.trim();
  const needle = query.toLowerCase();
  const byName = props.targets.filter((target) => target.label.toLowerCase().includes(needle));
  const byWord = props.targets.filter(
    (target) => !byName.includes(target) && target.words?.toLowerCase().includes(needle),
  );
  const person: JumpTarget[] =
    query === ""
      ? []
      : [
          {
            icon: "people",
            label: `查询成员「${query}」`,
            group: "成员查询",
            // 只有一个人对得上时直接进他的记录（见 `PeopleView`）
            to: { name: "people", query: { q: query }, state: { jump: true } },
          },
        ];
  // 数字和短码只会是人，排在最前
  return /^[#\d]/u.test(query) ? [...person, ...byName, ...byWord] : [...byName, ...byWord, ...person];
});
watch(text, () => (index.value = 0));

function open(): void {
  if (dialog.value && !dialog.value.open) {
    text.value = "";
    index.value = 0;
    dialog.value.showModal();
  }
}

function go(target: JumpTarget | undefined): void {
  if (target) {
    dialog.value?.close();
    void router.push(target.to);
  }
}

function move(step: number): void {
  const count = results.value.length;
  index.value = (index.value + step + count) % count;
  list.value?.children[index.value]?.scrollIntoView?.({ block: "nearest" });
}

/** 输入法还在选字时，回车是选字，不是跳转。 */
function onEnter(event: KeyboardEvent): void {
  if (!event.isComposing) {
    event.preventDefault();
    go(results.value[index.value]);
  }
}

function onKey(event: KeyboardEvent): void {
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === "k" &&
    // 别的弹窗开着时不叠上去
    !document.querySelector("dialog[open]")
  ) {
    event.preventDefault();
    open();
  }
}

onMounted(() => document.addEventListener("keydown", onKey));
onBeforeUnmount(() => document.removeEventListener("keydown", onKey));

const shortcut = /Mac|iPhone|iPad/u.test(navigator.userAgent) ? "⌘ K" : "Ctrl K";
</script>

<template>
  <button type="button" class="jump-open" aria-haspopup="dialog" @click="open">
    <AppIcon name="people" />
    <span>搜索页面或成员</span>
    <kbd>{{ shortcut }}</kbd>
  </button>
  <Teleport to="body">
    <!-- 点框外面：事件落在 dialog 自己身上 -->
    <dialog ref="dialog" class="modal jump" aria-label="快速跳转" @click.self="dialog?.close()">
      <input
        v-model="text"
        type="search"
        autofocus
        placeholder="功能名称、QQ号或昵称"
        aria-label="搜索页面或成员"
        role="combobox"
        aria-expanded="true"
        aria-controls="jump-results"
        :aria-activedescendant="`jump-${index}`"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter="onEnter"
      />
      <ul id="jump-results" ref="list" role="listbox" aria-label="结果">
        <li
          v-for="(target, at) in results"
          :id="`jump-${at}`"
          :key="target.label"
          role="option"
          :aria-selected="at === index"
          @pointermove="index = at"
          @click="go(target)"
        >
          <AppIcon :name="target.icon" />
          <span>{{ target.label }}</span>
          <span class="hint">{{ target.group }}</span>
        </li>
      </ul>
    </dialog>
  </Teleport>
</template>

<style scoped>
.jump-open {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  margin: 0 16px 8px;
  padding: 7px 12px;
  border: 1px solid var(--line);
  background: var(--sunken);
  color: var(--muted);
  font-weight: 400;
  box-shadow: none;
}

.jump-open:hover {
  border-color: var(--line-strong);
  background: var(--soft);
}

.jump-open kbd {
  margin-left: auto;
  font-family: inherit;
  font-size: 12px;
}

.jump {
  width: min(560px, calc(100vw - 32px));
  margin-top: 12vh;
  padding: 12px;
}

.jump input {
  width: 100%;
  min-height: 46px;
  font-size: 16px;
}

.jump ul {
  overflow-y: auto;
  max-height: min(420px, 55vh);
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.jump li {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-control);
  cursor: pointer;
}

.jump li > span:nth-of-type(1) {
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.jump li[aria-selected="true"] {
  background: var(--brand-soft);
}

.jump li .hint {
  flex: none;
  margin-left: auto;
  font-size: 13px;
}

@media (max-width: 860px) {
  .jump-open kbd {
    display: none;
  }

  .jump {
    margin-top: 16px;
  }
}
</style>
