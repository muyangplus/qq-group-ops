// 放在最前面：组件自己的样式要排在它后面，才能盖过它
import "@/styles.css";

import { createPinia } from "pinia";
import { createApp } from "vue";

import App from "@/App.vue";
import { applyTheme } from "@/lib/theme";
import { router } from "@/router";

applyTheme();

const app = createApp(App).use(createPinia()).use(router);
// 第一页的代码到了再换掉 index.html 里的启动画面，中间不闪空白；真的失败了也要挂上，才能显示原因
void router
  .isReady()
  .catch(() => undefined)
  .then(() => app.mount("#app"));
