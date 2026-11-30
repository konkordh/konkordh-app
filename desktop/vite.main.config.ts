import { defineConfig } from "vite";

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      // Konkord: uiohook-napi is native, copied into the package by forge.config.ts
      external: ["node-pipewire", "uiohook-napi", "loopback-capture"],
    },
  },
});
