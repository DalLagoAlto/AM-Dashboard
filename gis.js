import maplibregl from "maplibre-gl";
import proj4 from "proj4";
import "maplibre-gl/dist/maplibre-gl.css";

const assets = window.ASSETS;
const statusNames = { good: "Goed", attention: "Aandacht", critical: "Kritiek", unknown: "Onbekend" };
const statusColors = { good: "#48a88b", attention: "#e0a23f", critical: "#d76761", unknown: "#89949b" };
const typeFilter = document.querySelector("#gis-type-filter");
const statusFilter = document.querySelector("#gis-status-filter");
const count = document.querySelector("#gis-result-count");

const map = new maplibregl.Map({
  container: "gis-map",
  style: {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      },
      bag: { type: "geojson", data: { type: "FeatureCollection", features: [] } }
    },
    layers: [
      { id: "osm", type: "raster", source: "osm" },
      {
        id: "bag-buildings",
        type: "fill-extrusion",
        source: "bag",
        paint: {
          "fill-extrusion-color": "#d8dde2",
          "fill-extrusion-opacity": 0.9,
          "fill-extrusion-height": ["coalesce", ["get", "height"], ["get", "b3_hoogte"], 10]
        }
      },
      {
        id: "bridges",
        type: "fill",
        source: "bridges",
        paint: { "fill-color": ["get", "color"], "fill-opacity": 0.85, "fill-outline-color": "#ffffff" }
      }
    ]
  },
  center: [4.9003, 52.3728],
  zoom: 14,
  pitch: 45,
  maxPitch: 80
});
map.addControl(new maplibregl.NavigationControl(), "top-right");
map.addControl(new maplibregl.ScaleControl(), "bottom-left");

map.on("error", (e) => {
  if (e?.error?.type === "tile" || e?.sourceId === "osm") document.querySelector("#tile-warning").hidden = false;
});

const BAG_API = "https://api.3dbag.nl/collections/pand/items";
proj4.defs("EPSG:28992", "+proj=sterea +lat_0=52.15621555555555 +lon_0=5.38763888888889 +k=0.9999079 +x_0=155000 +y_0=463000 +ellps=bessel +towgs84=565.417,50.3319,465.552,-0.398957,0.343988,-1.8774,4.0725 +units=m +no_defs");
const rd = proj4("EPSG:4326", "EPSG:28992");
function cityJsonToGeoJson(data) {
  const features = [];
  for (const obj of Object.values(data.features?.[0]?.CityObjects || {})) {
    const attr = obj.attributes || {};
    const height = Math.max(3, (attr.b3_h_dak_max ?? 10) - (attr.b3_h_maaiveld ?? 0));
    for (const geom of obj.geometry || []) {
      for (const ring of geom.boundaries?.[0] || []) {
        const coords = ring.map(([x, y]) => rd.forward([x, y]));
        if (coords.length >= 3) {
          features.push({ type: "Feature", properties: { height }, geometry: { type: "Polygon", coordinates: [coords] } });
        }
      }
    }
  }
  return { type: "FeatureCollection", features };
}
async function loadBag() {
  try {
    const b = map.getBounds();
    // knippen op Noord-Holland (EPSG:4326)
    const NH = { w: 4.6, s: 52.2, e: 5.7, n: 53.7 };
    const west = Math.max(b.getWest(), NH.w), south = Math.max(b.getSouth(), NH.s);
    const east = Math.min(b.getEast(), NH.e), north = Math.min(b.getNorth(), NH.n);
    const [w, s] = rd.forward([west, south]);
    const [e, n] = rd.forward([east, north]);
    const url = `${BAG_API}?limit=5000&bbox=${w},${s},${e},${n}`;
    const resp = await fetch(url);
    if (!resp.ok) return;
    const data = await resp.json();
    map.getSource("bag").setData(cityJsonToGeoJson(data));
  } catch { /* 3dBAG niet bereikbaar */ }
}
let bagTimer = null;
let lastBbox = "";
map.on("moveend", () => {
  clearTimeout(bagTimer);
  bagTimer = setTimeout(() => {
    const b = map.getBounds();
    const key = `${b.getWest().toFixed(5)},${b.getSouth().toFixed(5)},${b.getEast().toFixed(5)},${b.getNorth().toFixed(5)}`;
    if (key === lastBbox) return;
    lastBbox = key;
    loadBag();
  }, 400);
});

const markerNodes = [];
function renderMarkers() {
  for (const m of markerNodes) m.remove();
  markerNodes.length = 0;
  const visible = assets.filter((asset) =>
    (!typeFilter.value || asset.type === typeFilter.value) &&
    (!statusFilter.value || asset.status === statusFilter.value)
  );
  const features = [];
  for (const asset of visible) {
    const color = statusColors[asset.status] || statusColors.unknown;
    const popup = new maplibregl.Popup({ offset: 12 }).setHTML(
      `<strong>${asset.name}</strong><br><span>${asset.type} · ${asset.neighborhood} · ${statusNames[asset.status]}</span><br><a href="asset.html?id=${encodeURIComponent(asset.id)}">Open asset →</a>`
    );
    if (asset.shape && asset.shape.length >= 3) {
      features.push({
        type: "Feature",
        properties: { color, id: asset.id },
        geometry: { type: "Polygon", coordinates: [[...asset.shape.map(([lat, lng]) => [lng, lat]), ...(asset.shape.length ? [[asset.shape[0][1], asset.shape[0][0]]] : [])]] }
      });
      const el = document.createElement("div");
      el.style.cssText = `width:12px;height:12px;border-radius:50%;background:${color};border:2px solid #fff;cursor:pointer;`;
      el.addEventListener("click", () => popup.setLngLat([asset.lng, asset.lat]).addTo(map));
      const m = new maplibregl.Marker({ element: el }).setLngLat([asset.lng, asset.lat]).addTo(map);
      markerNodes.push(m);
    } else {
      const el = document.createElement("div");
      el.style.cssText = `width:${asset.status === "critical" ? 18 : 14}px;height:${asset.status === "critical" ? 18 : 14}px;border-radius:50%;background:${color};border:2px solid #fff;cursor:pointer;`;
      el.addEventListener("click", () => popup.setLngLat([asset.lng, asset.lat]).addTo(map));
      const m = new maplibregl.Marker({ element: el }).setLngLat([asset.lng, asset.lat]).addTo(map);
      markerNodes.push(m);
    }
  }
  if (map.getSource("bridges")) map.getSource("bridges").setData({ type: "FeatureCollection", features });
  count.textContent = `${visible.length} objecten op de kaart`;
}

map.on("load", () => {
  map.addSource("bridges", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  loadBag();
  renderMarkers();
});

for (const type of [...new Set(assets.map((asset) => asset.type))].sort()) {
  const option = document.createElement("option");
  option.value = type;
  option.textContent = type;
  typeFilter.append(option);
}

typeFilter.addEventListener("change", renderMarkers);
statusFilter.addEventListener("change", renderMarkers);

(() => {
  const id = new URLSearchParams(location.search).get("id");
  if (!id) return;
  document.querySelectorAll('.nav-link[href], .workspace-nav a[href], .section-link[href]').forEach((link) => {
    if (link.hostname && link.hostname !== location.hostname) return;
    const url = new URL(link.getAttribute("href"), location.href);
    if (url.pathname.endsWith("index.html") || url.pathname === "/" || url.pathname === "") return;
    url.searchParams.set("id", id);
    link.href = url.pathname + url.search + url.hash;
  });
})();
