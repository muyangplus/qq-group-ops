import { onBeforeUnmount, onMounted, watch, type Ref, type WatchSource } from "vue";

/** `item` 在可滚动的 `box` 里的位置（不管中间隔了几层）。 */
function offsetIn(box: HTMLElement, item: HTMLElement): { x: number; y: number } {
  const outer = box.getBoundingClientRect();
  const inner = item.getBoundingClientRect();
  return {
    x: inner.left - outer.left - box.clientLeft + box.scrollLeft,
    y: inner.top - outer.top - box.clientTop + box.scrollTop,
  };
}

/**
 * 选中项底下那块会滑过去的底色（分段标签、侧栏）。
 *
 * 只量选中项的位置，写成容器上的 `--slide-*` 变量；底色本身是 `styles.css` 里 `[data-slide]::before`。
 * 还没量到之前不写 `data-slide`，选中项用自己的底色，所以没有脚本尺寸（测试环境）时也看得出选了哪个。
 */
export function useSlider(
  container: Readonly<Ref<HTMLElement | null>>,
  selected: string,
  sources: WatchSource[],
  onMove?: (top: number, item: HTMLElement) => void,
): void {
  let observer: ResizeObserver | undefined;

  function place(): void {
    const box = container.value;
    const item = box?.querySelector<HTMLElement>(selected);
    if (!box) {
      return;
    }
    if (!item || item.offsetWidth === 0) {
      delete box.dataset["slide"];
      return;
    }
    const { x, y } = offsetIn(box, item);
    box.style.setProperty("--slide-x", `${x}px`);
    box.style.setProperty("--slide-y", `${y}px`);
    box.style.setProperty("--slide-w", `${item.offsetWidth}px`);
    box.style.setProperty("--slide-h", `${item.offsetHeight}px`);
    box.dataset["slide"] = "";
  }

  function move(): void {
    place();
    const box = container.value;
    const item = box?.querySelector<HTMLElement>(selected);
    if (box && item) {
      onMove?.(offsetIn(box, item).y, item);
    }
  }

  onMounted(() => {
    move();
    // 换外观、字体到位、数字变长都会改变尺寸
    if (typeof ResizeObserver === "function" && container.value) {
      observer = new ResizeObserver(place);
      observer.observe(container.value);
      for (const child of container.value.children) {
        observer.observe(child);
      }
    }
  });
  watch(sources, move, { flush: "post" });
  onBeforeUnmount(() => observer?.disconnect());
}
