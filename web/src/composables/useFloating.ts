import { onBeforeUnmount, type Ref } from "vue";

/**
 * `<details>` 的浮层：展开时把面板用 `position: fixed` 贴在触发处旁边。
 *
 * 表格外面有横向滚动框，普通的绝对定位会被它裁掉；用 fixed 就不会，
 * 代价是页面一滚动位置就不对了，所以滚动、点别处、按 Esc 都直接收起。
 */
export function useFloating(
  details: Readonly<Ref<HTMLDetailsElement | null>>,
  panel: Readonly<Ref<HTMLElement | null>>,
): { onToggle: () => void; close: () => void } {
  const GAP = 6;
  const EDGE = 8;

  function place(): void {
    const anchor = details.value?.getBoundingClientRect();
    const box = panel.value;
    if (!anchor || !box) {
      return;
    }
    const { offsetWidth: width, offsetHeight: height } = box;
    const left = Math.min(anchor.left, window.innerWidth - width - EDGE);
    const below = anchor.bottom + GAP;
    const top =
      below + height > window.innerHeight - EDGE ? anchor.top - height - GAP : below;
    box.style.left = `${Math.max(EDGE, left)}px`;
    box.style.top = `${Math.max(EDGE, top)}px`;
  }

  function close(): void {
    if (details.value) {
      details.value.open = false;
    }
  }

  function onPointer(event: Event): void {
    if (!details.value?.contains(event.target as Node)) {
      close();
    }
  }

  function onScroll(event: Event): void {
    // 面板自己在滚（内容太长）不算
    if (!panel.value?.contains(event.target as Node)) {
      close();
    }
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      close();
      details.value?.querySelector("summary")?.focus();
    }
  }

  function unlisten(): void {
    document.removeEventListener("pointerdown", onPointer, true);
    document.removeEventListener("scroll", onScroll, true);
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("resize", close);
  }

  function onToggle(): void {
    unlisten();
    const open = details.value?.open === true;
    // 操作列是 sticky 的，各行自成一层：展开的那格要抬到后面几行之上
    details.value?.closest("td")?.classList.toggle("raised", open);
    if (!open) {
      return;
    }
    place();
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
  }

  onBeforeUnmount(unlisten);

  return { onToggle, close };
}
