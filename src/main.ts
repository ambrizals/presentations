import { createApp } from "vue";
import App from "./App.vue";
import router from "./router";
import { i18n } from "./i18n";
import { initLocale } from "@/i18n/useLocale";
import "./style.css";

// Bahasa dimuat sebelum dipasang agar tidak ada kedipan bahasa yang salah.
initLocale().finally(() => createApp(App).use(router).use(i18n).mount("#app"));
