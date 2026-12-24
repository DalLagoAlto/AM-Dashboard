import L from "leaflet";
import "leaflet/dist/leaflet.css";

const assets = window.ASSETS;
const statusNames = { good: "Goed", attention: "Aandacht", critical: "Kritiek", unknown: "Onbekend" };
const typeFilter = document.querySelector("#gis-type-filter");
const statusFilter = document.querySelector("#gis-status-filter");
const count = document.querySelector("#gis-result-count");
const map = L.map("gis-map").setView([52.3728, 4.9003], 12);
const markers = L.layerGroup().addTo(map);

const tileWarning = document.querySelector("#tile-warning");
const tileLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
});
tileLayer.on("tileerror", () => { tileWarning.hidden = false; });
tileLayer.addTo(map);

for (const type of [...new Set(assets.map((asset) => asset.type))].sort()) {
  const option = document.createElement("option");
  option.value = type;
  option.textContent = type;
  typeFilter.append(option);
}

function renderMarkers() {
  const visible = assets.filter((asset) =>
    (!typeFilter.value || asset.type === typeFilter.value) &&
    (!statusFilter.value || asset.status === statusFilter.value)
  );
  markers.clearLayers();
  for (const asset of visible) {
    const fillColor = { good: "#48a88b", attention: "#e0a23f", critical: "#d76761", unknown: "#89949b" }[asset.status];
    let marker;
    if (asset.shape && asset.shape.length >= 3) {
      marker = L.polygon(asset.shape, { color: "#fff", weight: 2, fillColor, fillOpacity: 0.85 });
    } else {
      marker = L.circleMarker([asset.lat, asset.lng], {
        radius: asset.status === "critical" ? 9 : 7,
        color: "#fff",
        weight: 2,
        fillColor,
        fillOpacity: 1
      });
    }
    const popup = document.createElement("div");
    popup.className = "gis-popup";
    const name = document.createElement("strong");
    name.textContent = asset.name;
    const location = document.createElement("span");
    location.textContent = `${asset.type} · ${asset.neighborhood} · ${statusNames[asset.status]}`;
    const link = document.createElement("a");
    link.href = `asset.html?id=${encodeURIComponent(asset.id)}`;
    link.textContent = "Open asset →";
    popup.append(name, location, link);
    marker.bindPopup(popup).addTo(markers);
  }
  count.textContent = `${visible.length} objecten op de kaart`;
}

typeFilter.addEventListener("change", renderMarkers);
statusFilter.addEventListener("change", renderMarkers);
document.querySelector("#gis-reset").addEventListener("click", () => {
  typeFilter.value = "";
  statusFilter.value = "";
  map.setView([52.3728, 4.9003], 12);
  renderMarkers();
});
renderMarkers();

  // generiek: alle nav-links binnen deze pagina krijgen het huidige asset-id mee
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
