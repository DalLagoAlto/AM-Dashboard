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

  const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/pyodide.js";
  const IFOPSH_VERSION = "0.9.1+a963c38";
  const IFOPSH_TAG = "cp313-cp313-pyemscripten_2025_0_wasm32";
  const IFOPSH_WHEELS = [
    "ifcopenshell",
    "ifcopenshell_parse_schema_ifc2x3",
    "ifcopenshell_parse_schema_ifc4",
    "ifcopenshell_parse_schema_ifc4x3_add2",
    "ifcopenshell_geometry_kernel_manifold",
    "ifcopenshell_geometry_mapping_ifc2x3",
    "ifcopenshell_geometry_mapping_ifc4",
    "ifcopenshell_geometry_mapping_ifc4x3_add2"
  ].map((name) => `https://ifcopenshell.github.io/wasm-wheels/modular/${IFOPSH_VERSION}/${name}-${IFOPSH_VERSION}-${IFOPSH_TAG}.whl`);

  const EXTRACT_PY = `
import ifcopenshell, ifcopenshell.geom, json
f = ifcopenshell.open("/tmp/model.ifc")
s = ifcopenshell.geom.settings()
s.set("weld-vertices", True)
s.set("use-world-coords", True)
k = ifcopenshell.geom.kernel(s, f, geometry_library="manifold")
out = []
errors = []
for p in f.by_type("IfcProduct"):
    if not getattr(p, "Representation", None):
        continue
    try:
        sh = k.create_shape(p)
        g = sh.geometry
        out.append({"name": str(p.Name or p.GlobalId), "verts": list(g.verts), "faces": list(g.faces)})
    except Exception as e:
        errors.append(str(p.GlobalId) + ": " + str(e))
json.dumps({"schema": str(f.schema), "parts": out, "errorCount": len(errors), "errors": errors[:5]})
`;

  let pyodide = null;
  let three = null;
  let scene, camera, renderer, controls, modelGroup;
  let loadSequence = 0;

  async function ensurePyodide(onProgress) {
    if (pyodide) return pyodide;
    onProgress("Pyodide laden (Python in WASM)...");
    if (!window.loadPyodide) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = PYODIDE_URL;
        script.onload = resolve;
        script.onerror = () => reject(new Error("Pyodide CDN onbereikbaar"));
        document.head.append(script);
      });
    }
    pyodide = await window.loadPyodide();
    onProgress("IfcOpenShell WASM installeren...");
    await pyodide.loadPackage(["micropip", "numpy"]);
    const micropip = pyodide.pyimport("micropip");
    await micropip.install("typing-extensions");
    await micropip.install(IFOPSH_WHEELS);
    return pyodide;
  }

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

  function statusColor(status) {
    return { good: 0x48a88b, attention: 0xe0a23f, critical: 0xd76761, unknown: 0x89949b }[status] || 0x89949b;
  }

  input.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const sequence = ++loadSequence;
    let fileData = null;
    try {
      fileData = await file.arrayBuffer();
    } catch {
      try { fileData = await new Response(file).arrayBuffer(); } catch { /* melding hieronder */ }
    }
    input.value = "";
    if (!fileData || fileData.byteLength === 0) {
      showStatus("Het bestand kon niet worden gelesen. Kies het bestand opnieuw.", true);
      return;
    }
    if (!/\.(ifc|ifczip|zip)$/i.test(file.name)) {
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
      const py = await ensurePyodide(showStatus);
      if (sequence !== loadSequence) return;
      showStatus("IFC-bestand naar WASM kopiëren...");
      py.FS.writeFile("/tmp/model.ifc", new Uint8Array(fileData));
      showStatus("Geometrie uit IFC extraheren (IfcOpenShell)...");
      if (sequence !== loadSequence) return;
      const json = py.runPython(EXTRACT_PY);
      const result = JSON.parse(json);
      const parts = result.parts || [];
      if (sequence !== loadSequence) return;
      if (!parts.length) {
        const detail = result.errors?.length ? ` Eerste fout: ${result.errors[0]}` : "";
        throw new Error(`Geen geometrie gevonden (schema: ${result.schema || "?"}, ${result.errorCount || 0} productfouten).${detail}`);
      }
      modelGroup.clear();
      const material = new T.MeshStandardMaterial({ color: statusColor(asset.status), roughness: 0.8, metalness: 0.05 });
      let objectCount = 0;
      const box = new T.Box3();
      for (const part of parts) {
        if (!part.verts.length || !part.faces.length) continue;
        const geometry = new T.BufferGeometry();
        geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(part.verts), 3));
        geometry.setIndex(new T.BufferAttribute(new Uint32Array(part.faces), 1));
        geometry.computeVertexNormals();
        const mesh = new T.Mesh(geometry, material);
        mesh.userData.name = part.name;
        modelGroup.add(mesh);
        geometry.computeBoundingBox();
        box.union(geometry.boundingBox);
        objectCount++;
      }
      if (!objectCount) throw new Error("Geen geometrie gevonden in het IFC-bestand.");
      const center = box.getCenter(new T.Vector3());
      const size = box.getSize(new T.Vector3()).length() || 1;
      camera.position.set(center.x + size, center.y + size * 0.6, center.z + size);
      controls.target.copy(center);
      controls.update();
      modelInfo.textContent = `${file.name} · ${objectCount.toLocaleString("nl-NL")} objecten · IfcOpenShell ${IFOPSH_VERSION}`;
      fitButton.disabled = false;
      hideStatus();
    } catch (error) {
      console.error("IFC model kon niet worden geladen:", error);
      showStatus(`Het IFC-bestand kon niet worden geladen: ${error instanceof Error ? error.message : String(error)}`, true);
    }
  });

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
