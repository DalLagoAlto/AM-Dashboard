const assets = window.ASSETS;
const statusNames = { good: "Goed", attention: "Aandacht", critical: "Kritiek", unknown: "Onbekend" };
const ifcLiteWasmUrl = import.meta.env.DEV
  ? `${location.origin}/_ifc-lite/ifc-lite_bg.wasm`
  : (await import("@ifc-lite/wasm/ifc-lite_bg.wasm?url")).default;
let renderer;
let geometry;
let loadSequence = 0;

function initializeAssetPage() {
const assetId = new URLSearchParams(location.search).get("id") || assets[0].id;
const asset = assets.find((item) => item.id === assetId);
if (!asset) {
  document.title = "Asset niet gevonden | Amsterdam Assetmanagement";
  document.querySelector("#asset-title").textContent = "Asset niet gevonden";
  document.querySelector("#asset-subtitle").textContent = `Geen asset met ID ${assetId} in de huidige voorbeelddata.`;
  document.querySelector(".asset-summary").hidden = true;
  document.querySelector(".viewer-panel").hidden = true;
  document.querySelector(".license-note").hidden = true;
  document.querySelector(".heading-actions").replaceChildren();
  return;
}

document.title = `${asset.name} | Amsterdam Assetmanagement`;
document.querySelector("#breadcrumb-asset").textContent = asset.name;
document.querySelector("#asset-title").textContent = asset.name;
document.querySelector("#asset-subtitle").textContent = `${asset.type} · ${asset.neighborhood}`;
document.querySelector("#asset-id").textContent = asset.id;
document.querySelector("#asset-type").textContent = asset.type;
document.querySelector("#asset-neighborhood").textContent = asset.neighborhood;
document.querySelector("#asset-condition").textContent = asset.condition === null ? "Niet bekend" : `${asset.condition} / 5`;
document.querySelector("#asset-inspection").textContent = asset.inspection;
const status = document.querySelector("#asset-status");
status.textContent = statusNames[asset.status];
status.className = `status-value ${asset.status}`;

for (const link of [document.querySelector("#specifications-tab"), document.querySelector("#specifications-link")]) {
  link.href = `specifications.html?id=${encodeURIComponent(asset.id)}`;
}
document.querySelectorAll('.sidebar .nav-link[href^="asset.html"]').forEach((link) => {
  link.href = `asset.html?id=${encodeURIComponent(asset.id)}`;
});
document.querySelectorAll('.sidebar .nav-link[href^="specifications.html"]').forEach((link) => {
  link.href = `specifications.html?id=${encodeURIComponent(asset.id)}`;
});
document.querySelectorAll('a[href^="sensors.html"]').forEach((link) => {
  link.href = `sensors.html?id=${encodeURIComponent(asset.id)}`;
});

function showStatus(message, isError = false) {
  const loading = document.querySelector("#viewer-loading");
  loading.hidden = false;
  loading.classList.toggle("error", isError);
  document.querySelector("#viewer-status").textContent = message;
  document.querySelector("#viewer-placeholder").hidden = !isError;
}

function hideStatus() {
  document.querySelector("#viewer-loading").hidden = true;
  document.querySelector("#viewer-placeholder").hidden = true;
}

document.querySelector("#ifc-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const sequence = ++loadSequence;
  if (!/\.(ifc|step|stp|ifczip)$/i.test(file.name)) {
    showStatus("Kies een IFC-, STEP-, STP- of IFCZIP-bestand.", true);
    return;
  }
  if (!navigator.gpu) {
    showStatus("Deze browser ondersteunt WebGPU niet. Open deze pagina in een recente versie van Chrome of Edge.", true);
    return;
  }

  document.querySelector("#fit-model").disabled = true;
  document.querySelector("#viewer-placeholder").hidden = true;
  document.querySelector("#viewer-loading").hidden = false;
  document.querySelector("#viewer-loading").classList.remove("error");

  try {
    showStatus("IFC-bestand parseren...");
    const buffer = new Uint8Array(await file.arrayBuffer());
    const [{ IfcParser, unwrapIfcZipWithResources }, { GeometryProcessor }, { Renderer }] = await Promise.all([
      import("@ifc-lite/parser"),
      import("@ifc-lite/geometry"),
      import("@ifc-lite/renderer/core")
    ]);
    const modelBuffer = await unwrapIfcZipWithResources(buffer.buffer);
    const modelBytes = new Uint8Array(modelBuffer.model);
    const parser = new IfcParser();
    const store = await parser.parseColumnar(modelBuffer.model, {
      onProgress: ({ phase, percent }) => {
        if (sequence === loadSequence) showStatus(`${phase}: ${percent.toFixed(0)}%`);
      }
    });
    if (sequence !== loadSequence) return;

    showStatus("3D-weergave initialiseren...");
    if (!renderer) {
      renderer = new Renderer(document.querySelector("#ifc-canvas"));
      await renderer.init();
    }
    if (!geometry) {
      geometry = new GeometryProcessor({ tessellationQuality: "medium" });
      await geometry.init();
    }
    if (sequence !== loadSequence) return;

    const meshes = [];
    for await (const event of geometry.processAdaptive(modelBytes, { wasmUrls: { wasm: ifcLiteWasmUrl } })) {
      if (sequence !== loadSequence) return;
      if (event.type === "batch") {
        meshes.push(...event.meshes);
        showStatus(`Geometrie verwerken... ${meshes.length} onderdelen`);
      }
    }
    if (sequence !== loadSequence) return;
    if (meshes.length === 0) throw new Error("Dit IFC-bestand bevat geen renderbare 3D-geometrie.");

    renderer.loadGeometry(meshes);
    renderer.fitToView();
    renderer.requestRender();
    document.querySelector("#fit-model").disabled = false;
    document.querySelector("#model-info").textContent =
      `${file.name} · ${store.entityCount.toLocaleString("nl-NL")} IFC-entiteiten · ${store.schemaVersion}`;
    hideStatus();
  } catch (error) {
    console.error("IFC model kon niet worden geladen:", error);
    const message = error instanceof Error ? error.message : "Het IFC-model kon niet worden geladen.";
    showStatus(message.includes("GPU adapter")
      ? "Geen compatibele WebGPU-adapter gevonden. Controleer of hardwareversnelling aanstaat en probeer Chrome of Edge."
      : message, true);
  }
});

document.querySelector("#fit-model").addEventListener("click", () => {
  renderer?.fitToView();
  renderer?.requestRender();
});
}

initializeAssetPage();
