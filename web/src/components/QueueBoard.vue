<script setup lang="ts" generic="T">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import DetailFold from "@/components/DetailFold.vue";
import { useWideScreen } from "@/lib/media";
import { pinLeaving } from "@/lib/motion";
import { look } from "@/lib/theme";

/**
 * 等人处理的一批事（入群申请、申诉），两种外观两种摆法：
 * - 浅蓝卡片：一条一张卡，直接在卡上处理；
 * - 黑白双栏：左边列表、右边详情，可以全程用键盘；手机上放不下两栏，改成一列。
 *
 * 内容由插槽给，两种摆法用的是同一份：`who`（人、群、时间）、`text`（理由）、
 * `pick`（可选，勾选框，用来一次处理多条）、`extra`（补充信息）、`actions`（按钮）、`facts`（完整 ID 等细节，写成 dt / dd）。
 */
const props = defineProps<{
  items: T[];
  keyOf: (item: T) => string;
  /** 列表给读屏用的名字，也是「详情」的标题。 */
  label: string;
}>();

const emit = defineEmits<{
  /** 按了 A：通过。 */
  accept: [item: T];
  /** 按了 R：拒绝。 */
  reject: [item: T];
}>();

const wide = useWideScreen();
const split = computed(() => look.value === "mono" && wide.value);

/** 记位置而不是记那一条：处理完它从列表消失，同一位置就是下一条。 */
const index = ref(0);
const current = computed(() => props.items[index.value]);
watch(
  () => props.items.length,
  (length) => {
    index.value = Math.max(0, Math.min(index.value, length - 1));
  },
);

const list = ref<HTMLElement | null>(null);

function move(step: number): void {
  index.value = Math.max(0, Math.min(index.value + step, props.items.length - 1));
  list.value?.children[index.value]?.scrollIntoView?.({ block: "nearest" });
}

function onKey(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null;
  if (
    !split.value ||
    current.value === undefined ||
    event.repeat ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    target?.closest?.("input, select, textarea, dialog, .pop-panel") ||
    document.querySelector("dialog[open]")
  ) {
    return;
  }
  const actions: Record<string, () => void> = {
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1),
    a: () => emit("accept", current.value!),
    r: () => emit("reject", current.value!),
  };
  const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (action) {
    event.preventDefault();
    action();
  }
}

onMounted(() => document.addEventListener("keydown", onKey));
onBeforeUnmount(() => document.removeEventListener("keydown", onKey));
</script>

<template>
  <div v-if="split" class="queue-board split panel">
    <ul ref="list" :aria-label="label">
      <li v-for="(item, at) in items" :key="keyOf(item)" :class="{ pickable: $slots['pick'] }">
        <slot name="pick" :item="item" />
        <button
          type="button"
          class="bare entry"
          :aria-current="at === index ? 'true' : undefined"
          @click="index = at"
        >
          <slot name="who" :item="item" :large="false" />
          <span class="excerpt"><slot name="text" :item="item" /></span>
        </button>
      </li>
    </ul>
    <section v-if="current !== undefined" class="detail" aria-live="polite">
      <!-- 换一条时重新淡入，看得出右边已经换人了 -->
      <div :key="keyOf(current)" class="current p-8">
        <slot name="who" :item="current" :large="true" />
        <p class="say"><slot name="text" :item="current" /></p>
        <slot name="extra" :item="current" />
        <dl class="facts mt-6 border-0 border-t border-solid border-line pt-5">
          <slot name="facts" :item="current" />
        </dl>
      </div>
      <div class="bar">
        <slot name="actions" :item="current" :keys="true" />
        <span class="hint ml-auto flex items-center gap-1.5 text-[13px]">
          <span class="key">↑</span><span class="key">↓</span>切换条目
        </span>
      </div>
    </section>
  </div>

  <TransitionGroup
    v-else
    tag="ul"
    name="list"
    class="queue-board cards-grid"
    :aria-label="label"
    @before-leave="pinLeaving"
  >
    <li v-for="item in items" :key="keyOf(item)" class="panel request">
      <div v-if="$slots['pick']" class="flex items-center gap-3">
        <slot name="pick" :item="item" />
        <div class="min-w-0 flex-1"><slot name="who" :item="item" :large="false" /></div>
      </div>
      <slot v-else name="who" :item="item" :large="false" />
      <p class="say"><slot name="text" :item="item" /></p>
      <slot name="extra" :item="item" />
      <div class="do">
        <slot name="actions" :item="item" :keys="false" />
        <DetailFold :title="label"><slot name="facts" :item="item" /></DetailFold>
      </div>
    </li>
  </TransitionGroup>
</template>

<style scoped>
.cards-grid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
  gap: 18px;
}

.request {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  margin: 0;
  padding: 20px;
}

/* 增删移动时让给 `.list-*` 的过渡，两边都写会互相盖掉 */
.request:not(.list-move, .list-enter-active, .list-leave-active) {
  transition: box-shadow 0.2s;
}

.request:hover {
  box-shadow: var(--shadow-lift);
}

.request .say {
  flex: 1;
  font-size: 16px;
  overflow-wrap: anywhere;
}

.do {
  display: flex;
  align-items: center;
  gap: 10px;
}

.do > :deep(button) {
  flex: 1;
}

.split {
  display: grid;
  grid-template-columns: minmax(280px, 370px) minmax(0, 1fr);
  align-items: start;
}

.split > ul {
  min-height: 100%;
  border-right: 1px solid var(--line);
}

/* 勾选框在行按钮外面：点它只勾选，不切换右边的详情 */
.pickable {
  position: relative;
}

.pickable > :deep(.pick) {
  position: absolute;
  z-index: 1;
  top: 13px;
  left: 10px;
}

.pickable > .entry,
.pickable > .entry:hover {
  padding-left: 52px;
}

.entry,
.entry:hover {
  position: relative;
  width: 100%;
  padding: 13px 18px;
  border-bottom: 1px solid var(--line);
}

.entry {
  transition: background-color 0.15s;
}

.entry:hover {
  background: var(--row-hover);
}

.entry[aria-current] {
  background: var(--brand-soft);
}

.entry[aria-current]::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: var(--brand);
  animation: grow-y 0.2s ease-out;
}

.excerpt {
  display: block;
  overflow: hidden;
  margin-top: 4px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail {
  display: flex;
  flex-direction: column;
  align-self: stretch;
  min-height: 480px;
}

/* 列表比屏幕长时，详情和按钮都留在眼前 */
.detail > :first-child {
  position: sticky;
  top: 60px; /* 让开吸顶的标题行 */
}

.current {
  animation: appear 0.2s ease-out;
}

.detail .say {
  margin: 26px 0 20px;
  font-size: 20px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.bar {
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: auto;
  padding: 14px 32px;
  border-top: 1px solid var(--line);
  border-radius: 0 0 var(--radius) 0;
  background: var(--card);
}
</style>
