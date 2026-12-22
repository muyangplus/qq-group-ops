import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";

import { useScopeStore } from "@/stores/scope";

describe("换页面时接着用上次选的群", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("没选过、或这一页选不了那个群时，用页面自己的默认值", () => {
    const scope = useScopeStore();
    expect(scope.initial(["g1", "g2"], "g1")).toBe("g1");

    scope.group = "g9";
    expect(scope.initial(["g1", "g2"], "g1")).toBe("g1");
  });

  it("选过而且这一页也有，就用它", () => {
    const scope = useScopeStore();
    scope.group = "g2";
    expect(scope.initial(["g1", "g2"], "g1")).toBe("g2");
  });
});
