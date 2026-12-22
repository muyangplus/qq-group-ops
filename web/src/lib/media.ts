import { onScopeDispose, ref, type Ref } from "vue";

/** 屏幕够不够宽放侧栏和双栏；分界与 `tailwind.config.ts` 的 `md` 一致。 */
export function useWideScreen(): Ref<boolean> {
  const query = window.matchMedia?.("(min-width: 861px)");
  const wide = ref(query?.matches ?? true);
  const update = (): void => {
    wide.value = query?.matches ?? true;
  };
  query?.addEventListener?.("change", update);
  onScopeDispose(() => query?.removeEventListener?.("change", update));
  return wide;
}
