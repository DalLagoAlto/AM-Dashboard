import { defineConfig } from "vite";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const ifcLiteWasmPath = fileURLToPath(
  new URL("./node_modules/@ifc-lite/wasm/pkg/ifc-lite_bg.wasm", import.meta.url)
);

function ifcLiteWasmDevAsset() {
  const assetPaths = new Set([
    "/_ifc-lite/ifc-lite_bg.wasm",
    "/node_modules/.vite/deps/ifc-lite_bg.wasm",
    "/node_modules/@ifc-lite/wasm/pkg/ifc-lite_bg.wasm"
  ]);

  return {
    name: "ifc-lite-wasm-dev-asset",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const pathname = request.url?.split("?")[0];
        if (!pathname || !assetPaths.has(pathname)) {
          next();
          return;
        }

        if (request.method !== "GET" && request.method !== "HEAD") {
          response.statusCode = 405;
          response.end();
          return;
        }

        try {
          const bytes = await readFile(ifcLiteWasmPath);
          response.statusCode = 200;
          response.setHeader("Content-Type", "application/wasm");
          response.setHeader("Content-Length", bytes.byteLength);
          response.setHeader("Cache-Control", "no-cache");
          response.end(request.method === "HEAD" ? undefined : bytes);
        } catch (error) {
          next(error);
        }
      });
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [ifcLiteWasmDevAsset()],
  worker: { format: "es" },
  build: {
    rollupOptions: {
      input: {
        index: "index.html",
        gis: "gis.html",
        asset: "asset.html",
        specifications: "specifications.html",
        documents: "documents.html"
      }
    }
  }
});
