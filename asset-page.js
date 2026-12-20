const assets = window.ASSETS;
const statusNames = { good: "Goed", attention: "Aandacht", critical: "Kritiek", unknown: "Onbekend" };
let viewer;
let ifcLoader;
let xktLoader;
let ifcAPI;
let webIFC;
let currentModel;
let loadSequence = 0;
const fileBuffers = new Map();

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
  document.querySelectorAll('.sidebar .nav-link[href^="documents.html"]').forEach((link) => {
    link.search = `?section=${new URLSearchParams(link.search).get("section") || ""}&id=${encodeURIComponent(asset.id)}`;
  });
  document.querySelectorAll('.workspace-nav a[href^="documents.html"]').forEach((link) => {
    link.search = `?section=${new URLSearchParams(link.search).get("section") || ""}&id=${encodeURIComponent(asset.id)}`;
  });
  document.querySelectorAll('a[href^="sensors.html"]').forEach((link) => {
    link.href = `sensors.html?id=${encodeURIComponent(asset.id)}`;
  });

  const input = document.querySelector("#ifc-file");
  const fitButton = document.querySelector("#fit-model");
  const placeholder = document.querySelector("#viewer-placeholder");
  const loading = document.querySelector("#viewer-loading");
  const statusText = document.querySelector("#viewer-status");
  const modelInfo = document.querySelector("#model-info");

  function showStatus(message, isError = false) {
    loading.hidden = false;
    loading.classList.toggle("error", isError);
    statusText.textContent = message;
    placeholder.hidden = !isError;
  }

  function hideStatus() {
    loading.hidden = true;
    placeholder.hidden = true;
  }

  async function renderIfcMaterials(fileData) {
    const panel = document.querySelector("#materials-panel");
    const tableContainer = document.querySelector("#materials-table");
    const count = document.querySelector("#materials-count");
    try {
      const materials = await import("./materials.js");
      const modelID = ifcAPI.OpenModel(new Uint8Array(fileData));
      const result = materials.extractIfcMaterials(ifcAPI, modelID, webIFC);
      ifcAPI.CloseModel(modelID);
      if (!result.rows.length) {
        panel.hidden = true;
        return;
      }
      count.textContent = `${result.rows.length} regels`;
      materials.renderMaterialsTable(tableContainer, result);
      panel.hidden = false;
    } catch (error) {
      console.error("Materialen uit IFC lezen mislukt:", error);
      panel.hidden = true;
    }
  }

  input.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const sequence = ++loadSequence;
    let fileData = null;
    try {
      fileData = await file.arrayBuffer();
    } catch {
      try {
        fileData = await new Response(file).arrayBuffer();
      } catch { /* val door naar melding hieronder */ }
    }
    input.value = "";
    if (!fileData || fileData.byteLength === 0) {
      showStatus("Het bestand kon niet worden gelezen. Kopieer het bestand eerst naar de interne opslag van de tablet (bijv. via de bestanden-app) en probeer het opnieuw.", true);
      return;
    }
    if (!/\.(ifc|ifczip|xkt|step|stp)$/i.test(file.name)) {
      showStatus("Kies een IFC-, IFCZIP-, XKT-, STEP- of STP-bestand.", true);
      return;
    }
    const canvas = document.querySelector("#ifc-canvas");
    if (!canvas.getContext("webgl2") && !canvas.getContext("webgl")) {
      showStatus("Deze browser ondersteunt WebGL niet; het 3D-model kan niet worden weergegeven.", true);
      return;
    }

    fitButton.disabled = true;
    placeholder.hidden = true;
    loading.hidden = false;
    loading.classList.remove("error");
    showStatus("IFC-bestand laden...");

    try {
      if (!viewer) {
        const [{ Viewer, WebIFCLoaderPlugin, XKTLoaderPlugin }, WebIFC, wasmModule] = await Promise.all([
          import("@xeokit/xeokit-sdk"),
          import("web-ifc"),
          import("web-ifc/web-ifc.wasm?url")
        ]);
        const wasmUrl = wasmModule.default;
        viewer = new Viewer({ canvasId: "ifc-canvas" });
        webIFC = WebIFC;
        const dataSource = {
          getIFC(src, ok, error) {
            const buffer = fileBuffers.get(src);
            if (buffer) ok(buffer);
            else error("IFC-bestand niet gevonden in het geheugen.");
          },
          getXKT(src, ok, error) {
            const buffer = fileBuffers.get(src);
            if (buffer) ok(buffer);
            else error("XKT-bestand niet gevonden in het geheugen.");
          }
        };
        xktLoader = new XKTLoaderPlugin(viewer, { dataSource });
        ifcAPI = new webIFC.IfcAPI();
        ifcAPI.SetWasmPath(wasmUrl.slice(0, wasmUrl.lastIndexOf("/") + 1));
        showStatus("IFC-parser initialiseren...");
        await ifcAPI.Init();
        if (sequence !== loadSequence) return;
        ifcLoader = new WebIFCLoaderPlugin(viewer, { WebIFC, IfcAPI: ifcAPI, dataSource });
      }
      if (sequence !== loadSequence) return;
      const isXkt = /\.xkt$/i.test(file.name);
      showStatus(`${isXkt ? "XKT" : "IFC"}-bestand laden...`);
      const objectUrl = URL.createObjectURL(file);
      fileBuffers.set(objectUrl, fileData);
      const loader = isXkt ? xktLoader : ifcLoader;
      const model = loader.load({
        id: `model-${sequence}`,
        src: objectUrl,
        ...(isXkt ? {} : { excludeTypes: ["IfcSpace"] })
      });
      model.on("loaded", () => {
        const data = fileBuffers.get(objectUrl);
        fileBuffers.delete(objectUrl);
        URL.revokeObjectURL(objectUrl);
        if (sequence !== loadSequence) return;
        currentModel = model;
        viewer.cameraFlight.flyTo({ aabb: model.aabb, duration: 0.5 });
        modelInfo.textContent = `${file.name} · ${model.numObjects.toLocaleString("nl-NL")} objecten`;
        fitButton.disabled = false;
        hideStatus();
        if (!isXkt && ifcAPI && webIFC && data) {
          void renderIfcMaterials(data);
        }
      });
      model.on("error", (message) => {
        fileBuffers.delete(objectUrl);
        URL.revokeObjectURL(objectUrl);
        if (sequence !== loadSequence) return;
        const text = message instanceof Error ? message.message : typeof message === "string" && message ? message : "onbekende fout";
        showStatus(`Het IFC-bestand kon niet worden geladen: ${text}`, true);
      });
    } catch (error) {
      console.error("IFC model kon niet worden geladen:", error);
      showStatus(`Het IFC-bestand kon niet worden geladen: ${error instanceof Error ? error.message : String(error)}`, true);
    }
  });

  fitButton.addEventListener("click", () => {
    if (viewer && currentModel) viewer.cameraFlight.flyTo({ aabb: currentModel.aabb, duration: 0.5 });
  });
}

initializeAssetPage();
