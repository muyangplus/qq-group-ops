import { nextTick } from "vue";

/** 能不能放动画：系统设了「减少动态效果」、或浏览器太旧问不出来时，一律直接切换。 */
export function motionAllowed(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches ?? false;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => Promise<void>) => { finished: Promise<void> };
};

/** 整页换样子（外观、明暗）时淡入淡出；浏览器不支持就直接换。 */
export function crossfade(update: () => void): void {
  const page = document as ViewTransitionDocument;
  if (!page.startViewTransition || !motionAllowed()) {
    update();
    return;
  }
  page.startViewTransition(async () => {
    update();
    await nextTick();
  });
}

/** 列表里有东西离开时，把它钉在原地淡出，后面的才能同时补上来。给 `TransitionGroup` 的 `before-leave` 用。 */
export function pinLeaving(element: Element): void {
  const { style, offsetLeft, offsetTop, offsetWidth, offsetHeight } = element as HTMLElement;
  style.left = `${offsetLeft}px`;
  style.top = `${offsetTop}px`;
  style.width = `${offsetWidth}px`;
  style.height = `${offsetHeight}px`;
}

/** 把一块滚到页面顶上（编辑表单在列表下面，点「修改」后带过去）。 */
export function scrollToTop(element: HTMLElement | null): void {
  element?.scrollIntoView?.({ block: "start", behavior: motionAllowed() ? "smooth" : "auto" });
}

/** 弹窗关闭时留一份当时的样子淡出，盖在页面上但点不到；不影响真正的弹窗。 */
export function fadeOutCopy(dialog: HTMLDialogElement): void {
  if (!motionAllowed() || typeof dialog.animate !== "function") {
    return;
  }
  const { left, top, width, height } = dialog.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.className = "modal-leaving";
  layer.inert = true;
  const copy = document.createElement("div");
  copy.className = "modal";
  copy.append(...[...dialog.childNodes].map((node) => node.cloneNode(true)));
  // 复制出来的只是画面，不能和页面上的真控件重名（单选按钮重名会互相取消选中）
  for (const element of copy.querySelectorAll("[id], [name]")) {
    element.removeAttribute("id");
    element.removeAttribute("name");
  }
  Object.assign(copy.style, {
    position: "fixed",
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    overflow: "hidden",
  });
  layer.append(copy);
  document.body.append(layer);
  copy.animate({ transform: ["none", "translateY(8px) scale(0.98)"] }, { duration: 160, easing: "ease-in" });
  const fade = layer.animate({ opacity: [1, 0] }, { duration: 160, easing: "ease-in" });
  fade.onfinish = fade.oncancel = () => layer.remove();
}
