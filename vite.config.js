import { defineConfig } from "vite";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ifcLiteWasmPath = fileURLToPath(
  new URL("./node_modules/@ifc-lite/wasm/pkg/ifc-lite_bg.wasm", import.meta.url)
);
const documentsRoot = path.resolve(
  process.env.AM_DOCUMENTS_DIR || "/storage/emulated/0/Documents/Brug content"
);
const documentSections = {
  bestekken: ["bestekken", "bestek", "contractstukken"],
  garantiebepalingen: ["garantiebepalingen", "garantie bepalingen", "garanties", "garantie"],
  meldingen: ["meldingen", "melding"],
  hoeveelhedenstaten: ["hoeveelhedenstaten", "hoeveelheden staten", "hoeveelheidsstaten", "hoeveelheden", "hoeveelheidsstaat"],
  materiaalonderzoek: ["materiaalonderzoek", "materiaal onderzoeken", "materiaalonderzoeken"],
  inspectierapporten: ["inspectierapporten", "inspectierapport", "inspectiegegevens", "inspecties"],
  afgegevenvergunningen: ["afgegeven vergunningen", "afgegeven vergunning", "vergunningen"]
};
const documentMimeTypes = {
  ".pdf": "application/pdf",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".csv": "text/csv",
  ".txt": "text/plain",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp"
};

function normalizeFolderName(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isLoopbackRequest(request) {
  const address = request.socket.remoteAddress?.replace(/^::ffff:/, "");
  return address === "127.0.0.1" || address === "::1";
}

function jsonResponse(response, status, body) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.end(JSON.stringify(body));
}

async function findDocumentFolder(section) {
  const aliases = documentSections[section];
  if (!aliases) return { error: "Onbekende documentcategorie.", status: 400 };
  const entries = await readdir(documentsRoot, { withFileTypes: true });
  const aliasNames = new Set(aliases.map(normalizeFolderName));
  const matches = entries.filter((entry) => entry.isDirectory() && aliasNames.has(normalizeFolderName(entry.name)));
  if (matches.length > 1) {
    return { error: `Meerdere mappen gevonden voor ${section}.`, status: 409 };
  }
  if (matches.length === 0) {
    return { error: `Geen map gevonden voor ${section}.`, status: 404 };
  }
  return { path: path.join(documentsRoot, matches[0].name) };
}

async function collectSectionFiles(root, dir, section, depth, files) {
  if (depth > 3) return;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith("~$")) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectSectionFiles(root, fullPath, section, depth + 1, files);
      continue;
    }
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;
    if (section === "hoeveelhedenstaten" && !entry.name.toLowerCase().endsWith(".xlsx")) continue;
    const fileStat = await lstat(fullPath);
    if (!fileStat.isFile()) continue;
    const relativePath = path.relative(root, fullPath).split(path.sep).join("/");
    files.push({
      name: relativePath,
      size: fileStat.size,
      modifiedAt: fileStat.mtime.toISOString(),
      url: `/api/local-documents?section=${encodeURIComponent(section)}&file=${encodeURIComponent(relativePath)}`
    });
  }
}

async function handleLocalDocuments(request, response, next) {
  if (!request.url?.startsWith("/api/local-documents")) {
    next();
    return;
  }
  if (!isLoopbackRequest(request)) {
    jsonResponse(response, 403, { error: "Lokale bestanden zijn alleen vanaf deze tablet toegankelijk." });
    return;
  }
  if (request.method !== "GET") {
    jsonResponse(response, 405, { error: "Alleen GET-verzoeken zijn toegestaan." });
    return;
  }

  const requestUrl = new URL(request.url, "http://localhost");
  const section = requestUrl.searchParams.get("section") || "";
  let folder;
  try {
    folder = await findDocumentFolder(section);
  } catch (error) {
    if (error?.code === "ENOENT") {
      jsonResponse(response, 404, { error: "De map Brug content is niet gevonden. Controleer Termux-opslagtoestemming." });
      return;
    }
    if (error?.code === "EACCES" || error?.code === "EPERM") {
      jsonResponse(response, 403, { error: "Termux heeft geen toegang tot de opslag. Voer termux-setup-storage uit en geef toestemming." });
      return;
    }
    next(error);
    return;
  }
  if (folder.error) {
    jsonResponse(response, folder.status, { error: folder.error });
    return;
  }

  const requestedName = requestUrl.searchParams.get("file");
  if (requestedName !== null) {
    const normalized = path.normalize(requestedName);
    if (!requestedName || requestedName.includes("\0") || path.isAbsolute(normalized) || normalized === ".." || normalized.startsWith(`..${path.sep}`)) {
      jsonResponse(response, 400, { error: "Ongeldige bestandsnaam." });
      return;
    }
    if (section === "hoeveelhedenstaten" && !requestedName.toLowerCase().endsWith(".xlsx")) {
      jsonResponse(response, 415, { error: "Hoeveelhedenstaten zijn alleen als .xlsx beschikbaar." });
      return;
    }
    const filePath = path.join(folder.path, normalized);
    if (filePath !== folder.path && !filePath.startsWith(folder.path + path.sep)) {
      jsonResponse(response, 400, { error: "Ongeldige bestandsnaam." });
      return;
    }
    try {
      const fileStat = await lstat(filePath);
      if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
        jsonResponse(response, 404, { error: "Bestand niet gevonden." });
        return;
      }
      const bytes = await readFile(filePath);
      const extension = path.extname(requestedName).toLowerCase();
      const mimeType = documentMimeTypes[extension] || "application/octet-stream";
      const disposition = mimeType.startsWith("image/") || extension === ".pdf" ? "inline" : "attachment";
      const encodedName = encodeURIComponent(requestedName).replace(/['()*]/g, (character) =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`
      );
      response.statusCode = 200;
      response.setHeader("Content-Type", mimeType);
      response.setHeader("Content-Length", bytes.byteLength);
      response.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${encodedName}`);
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.end(bytes);
    } catch (error) {
      if (error?.code === "ENOENT") {
        jsonResponse(response, 404, { error: "Bestand niet gevonden." });
        return;
      }
      if (error?.code === "EACCES" || error?.code === "EPERM") {
        jsonResponse(response, 403, { error: "Termux heeft geen toegang tot dit bestand." });
        return;
      }
      next(error);
    }
    return;
  }

  try {
    const files = [];
    await collectSectionFiles(folder.path, folder.path, section, 0, files);
    files.sort((first, second) => first.name.localeCompare(second.name, "nl"));
    jsonResponse(response, 200, { section, files });
  } catch (error) {
    if (error?.code === "EACCES" || error?.code === "EPERM") {
      jsonResponse(response, 403, { error: "Termux heeft geen toegang tot deze map." });
      return;
    }
    next(error);
  }
}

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
        if (pathname === "/api/local-documents" || pathname?.startsWith("/api/local-documents/")) {
          await handleLocalDocuments(request, response, next);
          return;
        }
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
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" },
  build: {
    rollupOptions: {
      input: {
        index: "index.html",
        gis: "gis.html",
        asset: "asset.html",
        specifications: "specifications.html",
        documents: "documents.html",
        sensors: "sensors.html",
        vergunningenCheck: "vergunningen-check.html"
      }
    }
  }
});
