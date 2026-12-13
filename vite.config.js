import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  worker: { format: "es" },
  build: {
    rollupOptions: {
      input: {
        index: "index.html",
        gis: "gis.html",
        asset: "asset.html",
        specifications: "specifications.html"
      }
    }
  }
});
