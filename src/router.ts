import { createRouter, createWebHashHistory } from "vue-router";
import HomeView from "./views/HomeView.vue";
import ViewerView from "./views/ViewerView.vue";
import StudioView from "./views/StudioView.vue";

export default createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/", name: "home", component: HomeView },
    { path: "/present/:id", name: "present", component: ViewerView, props: true },
    { path: "/studio/:id", name: "studio", component: StudioView, props: true },
  ],
});
