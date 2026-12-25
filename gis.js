import maplibregl from "maplibre-gl";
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
        tiles: ["https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"],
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

map.on("error", () => {
  document.querySelector("#tile-warning").hidden = false;
});

const BAG_WFS = "https://api.3dbag.nl/wfs";
async function loadBag() {
  try {
    const b = map.getBounds();
    const bbox = `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()},EPSG:4326`;
    const url = `${BAG_WFS}?service=WFS&version=2.0.0&request=GetFeature&typeNames=pand_lod22&outputFormat=application/json&srsName=EPSG:4326&bbox=${encodeURIComponent(bbox)}`;
    const resp = await fetch(url);
    if (!resp.ok) return;
    const data = await resp.json();
    map.getSource("bag").setData(data);
  } catch { /* 3dBAG niet bereikbaar */ }
}
map.on("moveend", () => loadBag());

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
