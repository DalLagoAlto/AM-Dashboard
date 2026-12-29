const assets = window.ASSETS;
const statusNames = { good: "Goed", attention: "Aandacht", critical: "Kritiek", unknown: "Onbekend" };
let viewer;
let ifcLoader;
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
  document.querySelectorAll('.sidebar .nav-link[href^="documents.html"], .workspace-nav a[href^="documents.html"]').forEach((link) => {
    const section = new URLSearchParams(link.search).get("section") || "";
    link.search = `?section=${encodeURIComponent(section)}&id=${encodeURIComponent(asset.id)}`;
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

  const IFOPSH_VERSION = "0.9.1+a963c38";

  let ifcWorker = null;
  const IFC_DB = "am-ifc-cache";
  const IFC_STORE = "models";

  function idbOpen() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(IFC_DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(IFC_STORE, { keyPath: "key" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function cacheGet(key) {
    try {
      const db = await idbOpen();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IFC_STORE, "readonly").objectStore(IFC_STORE).get(key);
        tx.onsuccess = () => resolve(tx.result?.value || null);
        tx.onerror = () => reject(tx.error);
      });
    } catch { return null; }
  }

  async function cacheSet(key, value) {
    try {
      const db = await idbOpen();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IFC_STORE, "readwrite").objectStore(IFC_STORE).put({ key, value });
        tx.onsuccess = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch { /* cache is best-effort */ }
  }

  function ifcCacheKey(fileName, fileData) {
    return `${fileName}|${fileData.byteLength}`;
  }

  async function extractModelCached(fileName, fileData, onProgress) {
    const key = ifcCacheKey(fileName, fileData);
    const cached = await cacheGet(key);
    if (cached) {
      onProgress("Model uit cache geladen (IFC ongewijzigd)");
      return cached;
    }
    const result = await extractModel(fileData, onProgress);
    await cacheSet(key, result);
    return result;
  }

  function extractModel(fileData, onProgress) {
    if (!ifcWorker) {
      ifcWorker = new Worker(new URL("./ifc-worker.js", import.meta.url));
    }
    return new Promise((resolve, reject) => {
      const handler = (event) => {
        const msg = event.data;
        if (msg.type === "progress") onProgress(msg.message);
        else if (msg.type === "done") { ifcWorker.removeEventListener("message", handler); resolve(msg); }
        else if (msg.type === "error") { ifcWorker.removeEventListener("message", handler); reject(new Error(msg.message)); }
      };
      ifcWorker.addEventListener("message", handler);
      ifcWorker.postMessage({ fileData }, [fileData]);
    });
  }

  let pyodide = null;
  let three = null;
  let scene, camera, renderer, controls, modelGroup;
  let loadSequence = 0;

  async function ensureThree(canvas) {
    if (three) return three;
    three = await import("three");
    const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
    renderer = new three.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    scene = new three.Scene();
    scene.background = new three.Color(0xf5f7f8);
    camera = new three.PerspectiveCamera(50, 1, 0.01, 10000);
    camera.position.set(10, 10, 10);
    controls = new OrbitControls(camera, renderer.domElement);
    scene.add(new three.HemisphereLight(0xffffff, 0x8899aa, 1.2));
    const dir = new three.DirectionalLight(0xffffff, 1.0);
    dir.position.set(20, 40, 20);
    scene.add(dir);
    modelGroup = new three.Group();
    modelGroup.rotation.x = -Math.PI / 2;
    scene.add(modelGroup);
    const resize = () => {
      const frame = canvas.parentElement;
      renderer.setSize(frame.clientWidth, frame.clientHeight, false);
      camera.aspect = frame.clientWidth / Math.max(frame.clientHeight, 1);
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(canvas.parentElement);
    resize();
    const loop = () => {
      requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, camera);
    };
    loop();
    return three;
  }

  function materialColor(name) {
    const n = name.toLowerCase();
    if (n.includes("metselwerk") || n.includes("baksteen") || n.includes("brick")) return 0xa8442e;
    if (n.includes("beton") || n.includes("concrete")) return 0x9aa0a6;
    if (n.includes("staal") || n.includes("steel")) return 0x5b7fa6;
    if (n.includes("hout") || n.includes("timber") || n.includes("wood")) return 0xb98a4e;
    if (n.includes("asfalt")) return 0x3c3f43;
    if (n.includes("glas") || n.includes("glass")) return 0x9fd8e8;
    return statusColor(asset.status);
  }

  function statusColor(status) {
    return { good: 0x48a88b, attention: 0xe0a23f, critical: 0xd76761, unknown: 0x89949b }[status] || 0x89949b;
  }

  async function tryLoadTileset(fileName, sequence) {
    const base = fileName.replace(/\.[^.]+$/, "");
    const tilePath = `${base}_tiles/tileset.json`;
    try {
      const resp = await fetch(`/api/local-documents?section=${encodeURIComponent("ifc modellen")}&file=${encodeURIComponent(tilePath)}`, { cache: "no-store" });
      if (!resp.ok) return false;
      const three = await ensureThree(document.querySelector("#ifc-canvas"));
      const { TilesRenderer } = await import("3d-tiles-renderer");
      if (sequence !== loadSequence) return true;
      modelGroup.clear();
      const tiles = new TilesRenderer(resp.url);
      modelGroup.add(tiles);
      showStatus(`3D Tiles geladen: ${tilePath}`);
      return true;
    } catch {
      return false;
    }
  }

  async function loadIfcBuffer(fileName, fileData, partColorFn) {
    const sequence = ++loadSequence;
    if (await tryLoadTileset(fileName, sequence)) return;
    if (!fileData || fileData.byteLength === 0) {
      showStatus("Het bestand kon niet worden gelesen. Kies het bestand opnieuw.", true);
      return;
    }
    if (!/\.(ifc|ifczip|zip)$/i.test(fileName)) {
      showStatus("Kies een IFC- of IFCZIP-bestand (.ifc / .ifczip / .zip).", true);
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
    try {
      showStatus("3D-omgeving opzetten (Three.js)...");
      if (sequence !== loadSequence) return;
      const T = await ensureThree(canvas);
      showStatus("IfcOpenShell WASM laden (kan even duren)...");
      if (sequence !== loadSequence) return;
      const result = await extractModelCached(fileName, fileData, showStatus);
      const parts = result.parts || [];
      if (sequence !== loadSequence) return;
      if (!parts.length) {
        const detail = result.errors?.length ? ` Eerste fout: ${result.errors[0]}` : "";
        throw new Error(`Geen geometrie gevonden (schema: ${result.schema || "?"}, ${result.errorCount || 0} productfouten).${detail}`);
      }
      modelGroup.clear();
      const fallbackMaterial = new T.MeshStandardMaterial({ color: statusColor(asset.status), roughness: 0.8, metalness: 0.05 });
      let objectCount = 0;
      const box = new T.Box3();
      for (const part of parts) {
        if (!part.verts.length || !part.faces.length) continue;
        const geometry = new T.BufferGeometry();
        geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(part.verts), 3));
        geometry.setIndex(new T.BufferAttribute(new Uint32Array(part.faces), 1));
        geometry.computeVertexNormals();
        const override = partColorFn ? partColorFn(part) : null;
        const baseColor = override
          ?? (Array.isArray(part.color) && part.color.length === 3 ? new T.Color(part.color[0], part.color[1], part.color[2]) : null)
          ?? materialColor(part.material || "");
        const mat = new T.MeshStandardMaterial({ color: baseColor, roughness: 0.8, metalness: 0.05 });
        const mesh = new T.Mesh(geometry, mat);
        mesh.userData.name = part.name;
        mesh.userData.type = part.type;
        mesh.userData.globalId = part.globalId;
        modelGroup.add(mesh);
        geometry.computeBoundingBox();
        box.union(geometry.boundingBox);
        objectCount++;
      }
      if (!objectCount) throw new Error("Geen geometrie gevonden in het IFC-bestand.");
      const worldBox = new T.Box3().setFromObject(modelGroup);
      const center = worldBox.getCenter(new T.Vector3());
      const size = worldBox.getSize(new T.Vector3()).length() || 1;
      camera.position.set(center.x + size, center.y + size * 0.6, center.z + size);
      controls.target.copy(center);
      controls.update();
      setupControls(T, parts);
      renderMaterials(result.materials || [], fileName);
      modelInfo.textContent = `${fileName} · ${objectCount.toLocaleString("nl-NL")} objecten · IfcOpenShell ${IFOPSH_VERSION}`;
      fitButton.disabled = false;
      hideStatus();
    } catch (error) {
      console.error("IFC model kon niet worden geladen:", error);
      showStatus(`Het IFC-bestand kon niet worden geladen: ${error instanceof Error ? error.message : String(error)}`, true);
    }
  }

  input.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    input.value = "";
    try {
      await loadIfcBuffer(file.name, await file.arrayBuffer());
    } catch {
      try { await loadIfcBuffer(file.name, await new Response(file).arrayBuffer()); } catch { /* melding in load */ }
    }
  });

  async function autoLoadAssetIfc() {
    try {
      const response = await fetch("/api/local-documents?section=" + encodeURIComponent("ifc modellen"), { cache: "no-store" });
      if (!response.ok) return;
      const result = await response.json();
      const digits = asset.id.replace(/\D/g, "");
      const match = (result.files || []).find((f) => {
        const n = f.name.toLowerCase();
        return n.includes(asset.id.toLowerCase()) || (digits.length >= 3 && n.includes(digits)) || n.includes(asset.name.toLowerCase());
      });
      if (!match) return;
      showStatus(`IFC-model van ${asset.name} laden uit map "IFC modellen"...`);
      const fileResponse = await fetch(match.url);
      if (!fileResponse.ok) return;
      await loadIfcBuffer(match.name, await fileResponse.arrayBuffer());
    } catch { /* geen auto-model */ }
  }

  function listIfcVersions(files) {
    const digits = asset.id.replace(/\D/g, "");
    const versions = files
      .filter((f) => {
        const n = f.name.toLowerCase();
        return n.endsWith(".ifc") && (n.includes(asset.id.toLowerCase()) || (digits.length >= 3 && n.includes(digits)));
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const wrap = document.querySelector("#ifc-versions");
    const select = document.querySelector("#version-select");
    if (!wrap || versions.length < 1) { if (wrap) wrap.hidden = true; return versions; }
    wrap.hidden = false;
    select.replaceChildren();
    const oldSel = document.querySelector("#compare-old");
    const newSel = document.querySelector("#compare-new");
    oldSel.replaceChildren();
    newSel.replaceChildren();
    const label = (name) => {
      const m = name.match(/(\d{8})/);
      if (!m) return name;
      const d = m[1];
      return `${d.slice(6, 8)}-${d.slice(4, 6)}-${d.slice(0, 4)}`;
    };
    versions.forEach((v) => {
      for (const sel of [select, oldSel, newSel]) {
        const opt = document.createElement("option");
        opt.value = v.url;
        opt.textContent = label(v.name);
        opt.title = v.name;
        sel.append(opt);
      }
    });
    if (versions.length >= 2) {
      oldSel.selectedIndex = 0;
      newSel.selectedIndex = versions.length - 1;
    }
    select.addEventListener("change", async () => {
      const f = versions.find((v) => v.url === select.value);
      if (!f) return;
      const resp = await fetch(f.url);
      if (resp.ok) await loadIfcBuffer(f.name, await resp.arrayBuffer());
    });
    document.querySelector("#compare-versions").addEventListener("click", async () => {
      if (versions.length < 2) return;
      const older = versions.find((v) => v.url === oldSel.value) || versions[0];
      const newer = versions.find((v) => v.url === newSel.value) || versions[versions.length - 1];
      showStatus(`Versies vergelijken: ${older.name} vs ${newer.name}...`);
      const [oldResp, newResp] = await Promise.all([fetch(older.url), fetch(newer.url)]);
      const [oldBuf, newBuf] = await Promise.all([oldResp.arrayBuffer(), newResp.arrayBuffer()]);
      const oldResult = await extractModelCached(older.name, oldBuf, () => {});
      const newResult = await extractModelCached(newer.name, newBuf, showStatus);
      const oldIds = new Set((oldResult.parts || []).map((p) => p.globalId));
      const newIds = new Set((newResult.parts || []).map((p) => p.globalId));
      const added = newResult.parts.filter((p) => !oldIds.has(p.globalId)).length;
      const removed = oldResult.parts.filter((p) => !newIds.has(p.globalId)).length;
      document.querySelector("#version-info").textContent =
        `${newer.name}: ${newResult.parts.length} objecten (+${added} nieuw, -${removed} verwijderd t.o.v. ${older.name})`;
      const csvBtn = document.querySelector("#compare-csv");
      csvBtn.hidden = false;
      csvBtn.onclick = () => {
        const rows = [["Status", "Naam", "Type", "GlobalId", "Materiaal"]];
        for (const part of newResult.parts) {
          if (!oldIds.has(part.globalId)) rows.push(["Nieuw", part.name, part.type, part.globalId, part.material || ""]);
        }
        for (const part of oldResult.parts) {
          if (!newIds.has(part.globalId)) rows.push(["Verwijderd", part.name, part.type, part.globalId, part.material || ""]);
        }
        const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`).join(";")).join("\n");
        const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `ifc-diff-${older.name.replace(/\.[^.]+$/, "")}_vs_${newer.name.replace(/\.[^.]+$/, "")}.csv`;
        link.click();
        URL.revokeObjectURL(link.href);
      };
      await loadIfcBuffer(newer.name, newBuf, (part) => {
        if (!oldIds.has(part.globalId)) return 0xff2222;
        return null;
      });
    });
    return versions;
  }

  async function autoLoadAssetIfc() {
    let versions = [];
    try {
      const response = await fetch("/api/local-documents?section=" + encodeURIComponent("ifc modellen"), { cache: "no-store" });
      if (!response.ok) return;
      const result = await response.json();
      const digits = asset.id.replace(/\D/g, "");
      versions = listIfcVersions(result.files || []);
      const match = versions.find((f) => {
        const n = f.name.toLowerCase();
        return n.includes(asset.id.toLowerCase()) || (digits.length >= 3 && n.includes(digits)) || n.includes(asset.name.toLowerCase());
      });
      if (!match) return;
      showStatus(`IFC-model van ${asset.name} laden uit map "IFC modellen"...`);
      const fileResponse = await fetch(match.url);
      if (!fileResponse.ok) return;
      await loadIfcBuffer(match.name, await fileResponse.arrayBuffer());
    } catch { /* geen auto-model */ }
  }

  autoLoadAssetIfc();

  const toolbar = document.querySelector("#viewer-toolbar");
  const clipToggle = document.querySelector("#clip-toggle");
  const clipSlider = document.querySelector("#clip-slider");
  const isolateSelect = document.querySelector("#isolate-select");
  const measureToggle = document.querySelector("#measure-toggle");
  const edgesToggle = document.querySelector("#edges-toggle");
  const propsPanel = document.querySelector("#viewer-props");
  let clipPlane = null;
  let measureMode = false;
  let measurePoints = [];
  let raycaster = null;

  function renderMaterials(materials, fileName) {
    if (!materials.length) return;
    localStorage.setItem("ifc-materials-paspoort", JSON.stringify({
      file: fileName,
      when: new Date().toISOString(),
      rows: materials
    }));
  }

  function setupControls(T, parts) {
    toolbar.hidden = false;
    raycaster = new T.Raycaster();
    const types = [...new Set(parts.map((p) => p.type))].sort();
    for (const type of types) {
      const option = document.createElement("option");
      option.value = type;
      option.textContent = `${type} (${parts.filter((p) => p.type === type).length})`;
      isolateSelect.append(option);
    }
    const box = new T.Box3().setFromObject(modelGroup);
    clipPlane = new T.Plane(new T.Vector3(-1, 0, 0), 0);
    const size = box.getSize(new T.Vector3());
    const center = box.getCenter(new T.Vector3());
    clipSlider.oninput = () => {
      if (!clipPlane) return;
      const t = Number(clipSlider.value) / 100;
      clipPlane.constant = center.x + size.x * (0.5 - t);
      renderer.clippingPlanes = clipToggle.classList.contains("active") ? [clipPlane] : [];
    };
    clipToggle.addEventListener("click", () => {
      clipToggle.classList.toggle("active");
      renderer.localClippingEnabled = clipToggle.classList.contains("active");
      renderer.clippingPlanes = renderer.localClippingEnabled ? [clipPlane] : [];
      clipSlider.oninput();
    });
    isolateSelect.addEventListener("change", () => {
      const type = isolateSelect.value;
      modelGroup.children.forEach((mesh) => {
        mesh.visible = !type || mesh.userData.type === type;
      });
    });
    measureToggle.addEventListener("click", () => {
      measureMode = !measureMode;
      measureToggle.classList.toggle("active", measureMode);
      measurePoints = [];
      if (!measureMode) propsPanel.hidden = true;
    });
    edgesToggle.addEventListener("click", () => {
      const active = edgesToggle.classList.toggle("active");
      modelGroup.children.forEach((mesh) => {
        if (!mesh.userData.edges) {
          mesh.userData.edges = new T.LineSegments(new T.EdgesGeometry(mesh.geometry), new T.LineBasicMaterial({ color: 0x222222 }));
          mesh.add(mesh.userData.edges);
        }
        mesh.userData.edges.visible = active;
      });
    });
    renderer.domElement.addEventListener("click", (event) => {
      if (!raycaster || !modelGroup.children.length) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const pointer = new T.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(modelGroup.children.filter((m) => m.visible), false);
      if (!hits.length) return;
      const mesh = hits[0].object;
      if (measureMode) {
        measurePoints.push(hits[0].point);
        if (measurePoints.length === 2) {
          const dist = measurePoints[0].distanceTo(measurePoints[1]);
          propsPanel.hidden = false;
          propsPanel.innerHTML = `<strong>Afstand:</strong> ${dist.toFixed(2)} m`;
          measurePoints = [];
        }
        return;
      }
      propsPanel.hidden = false;
      propsPanel.innerHTML = `<strong>${mesh.userData.name || "object"}</strong><br>Type: ${mesh.userData.type || "?"}<br>GlobalId: ${mesh.userData.globalId || "?"}`;
    });
  }

  fitButton.addEventListener("click", () => {
    if (!modelGroup || !three || !camera || !controls) return;
    const box = new three.Box3().setFromObject(modelGroup);
    if (box.isEmpty()) return;
    const center = box.getCenter(new three.Vector3());
    const size = box.getSize(new three.Vector3()).length() || 1;
    camera.position.set(center.x + size, center.y + size * 0.6, center.z + size);
    controls.target.copy(center);
    controls.update();
  });
}

initializeAssetPage();
