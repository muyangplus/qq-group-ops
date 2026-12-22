import { createPinia } from "pinia";
import { createApp } from "vue";

import App from "@/App.vue";
import { applyTheme } from "@/lib/theme";
import { router } from "@/router";
import "@/styles.css";

applyTheme();
createApp(App).use(createPinia()).use(router).mount("#app");
