import { defineConfig } from "vite";

// base "./" — чтобы сайт работал на GitHub Pages по адресу /<имя-репозитория>/
export default defineConfig({
  base: "./",
  build: { chunkSizeWarningLimit: 2000 },
});
