import { defineConfig } from "vite";

// https://vitejs.dev/config
// Konkord: when this app was built, shown in the settings and on the loading screen
export default defineConfig({
  define: {
    __DESKTOP_BUILT__: JSON.stringify(new Date().toISOString()),
  },
});
