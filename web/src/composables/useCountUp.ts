import { onScopeDispose, ref, watch, type Ref } from "vue";

import { motionAllowed } from "@/lib/motion";

const DURATION_MS = 500;

/** 数字变了就快速滚到新值；第一次拿到时从 0 开始。不放动画时直接显示。 */
export function useCountUp(source: () => number | null): Ref<number | null> {
  const shown = ref(motionAllowed() && source() !== null ? 0 : source());
  let frame = 0;

  watch(
    source,
    (target) => {
      cancelAnimationFrame(frame);
      if (target === null || !motionAllowed()) {
        shown.value = target;
        return;
      }
      const from = shown.value ?? 0;
      const start = performance.now();
      const step = (now: number): void => {
        const progress = Math.min(1, Math.max(0, (now - start) / DURATION_MS));
        shown.value = Math.round(from + (target - from) * (1 - (1 - progress) ** 3));
        if (progress < 1) {
          frame = requestAnimationFrame(step);
        }
      };
      frame = requestAnimationFrame(step);
    },
    { immediate: true },
  );
  onScopeDispose(() => cancelAnimationFrame(frame));
  return shown;
}
