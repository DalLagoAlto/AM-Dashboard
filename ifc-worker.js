const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/pyodide.js";
const PYODIDE_INDEX = "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/";
const IFOPSH_VERSION = "0.9.1+a963c38";
const IFOPSH_TAG = "cp313-cp313-pyemscripten_2025_0_wasm32";
const IFOPSH_WHEELS_PARSE = [
  "ifcopenshell",
  "ifcopenshell_parse_schema_ifc2x3",
  "ifcopenshell_parse_schema_ifc4",
  "ifcopenshell_parse_schema_ifc4x3_add2"
].map((name) => `https://ifcopenshell.github.io/wasm-wheels/modular/${IFOPSH_VERSION}/${name}-${IFOPSH_VERSION}-${IFOPSH_TAG}.whl`);
const IFOPSH_WHEELS_GEOM = [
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
materials = []
errors = []
def material_names(p):
    names = []
    for rel in getattr(p, "HasAssociations", []) or []:
        if rel.is_a("IfcRelAssociatesMaterial"):
            m = rel.RelatingMaterial
            if m.is_a("IfcMaterial"):
                names.append(str(m.Name))
            elif m.is_a("IfcMaterialLayerSet"):
                names.append(" / ".join(str(l.Material.Name) for l in m.MaterialLayers if l.Material))
            elif m.is_a("IfcMaterialList"):
                names.extend(str(x.Name) for x in m.Materials if x)
    return names
def product_color(p):
    try:
        for item in getattr(p.Representation, "RepresentationItems", []) or []:
            for styled in getattr(item, "StyledByItem", []) or []:
                for style in getattr(styled, "Styles", []) or []:
                    st = style.Styles[0] if getattr(style, "Styles", None) else None
                    if st and st.is_a("IfcSurfaceStyle"):
                        for sub in getattr(st, "Styles", []) or []:
                            if sub.is_a("IfcSurfaceStyleRendering"):
                                c = getattr(sub, "SurfaceColour", None)
                                if c and c.is_a("IfcColourRgb"):
                                    return [c.Red, c.Green, c.Blue]
    except Exception:
        pass
    return None
def material_rows(p):
    rows = []
    for mat in material_names(p):
        rows.append({"onderdeel": str(p.Name or p.GlobalId), "code": p.is_a() + " · " + str(p.GlobalId), "materiaal": mat, "hoeveelheid": "", "eenheid": ""})
    return rows
for p in f.by_type("IfcProduct"):
    if not getattr(p, "Representation", None):
        continue
    materials.extend(material_rows(p))
    try:
        sh = k.create_shape(p)
        g = sh.geometry
        mats = material_names(p)
        out.append({"name": str(p.Name or p.GlobalId), "globalId": str(p.GlobalId), "type": p.is_a(), "verts": list(g.verts), "faces": list(g.faces), "color": product_color(p), "material": " / ".join(mats)})
    except Exception as e:
        errors.append(str(p.GlobalId) + ": " + str(e))
json.dumps({"schema": str(f.schema), "parts": out, "materials": materials, "errorCount": len(errors), "errors": errors[:5]})
`;

let pyodidePromise = null;

async function getPyodide() {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      self.postMessage({ type: "progress", message: "Pyodide laden (Python in WASM)..." });
      if (!self.loadPyodide) importScripts(PYODIDE_URL);
      const py = await self.loadPyodide({ indexURL: PYODIDE_INDEX });
      self.postMessage({ type: "progress", message: "IfcOpenShell WASM installeren..." });
      await py.loadPackage(["micropip", "numpy"]);
      const micropip = py.pyimport("micropip");
      await micropip.install("typing-extensions");
      await micropip.install(IFOPSH_WHEELS_PARSE);
      await micropip.install(IFOPSH_WHEELS_GEOM);
      return py;
    })();
  }
  return pyodidePromise;
}

self.onmessage = async (event) => {
  const { fileData } = event.data;
  try {
    self.postMessage({ type: "progress", message: "IFC-bestand naar WASM kopiëren..." });
    const py = await getPyodide();
    py.FS.writeFile("/tmp/model.ifc", new Uint8Array(fileData));
    self.postMessage({ type: "progress", message: "Geometrie uit IFC extraheren (IfcOpenShell)..." });
    const json = py.runPython(EXTRACT_PY);
    const result = JSON.parse(json);
    self.postMessage({ type: "done", ...result });
  } catch (error) {
    self.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
