import { getDeckExpansionAlarm } from "./sensor-state.js";
import { getWarrantyAlerts, getWarrantyWarningDays } from "./warranty.js";

const assets = window.ASSETS;
const statusNames = { good: "Goed", attention: "Aandacht", critical: "Kritiek", unknown: "Onbekend" };
const statusEn = (st) => {
  const normalized = String(st ?? "").trim().toLocaleLowerCase("nl");
  return ({ goed: "good", aandacht: "attention", kritiek: "critical", onbekend: "unknown" }[normalized] || normalized);
};
const rows = document.querySelector("#asset-rows");
const markers = document.querySelector("#map-markers");
const searchInput = document.querySelector("#asset-search-input");
const typeFilter = document.querySelector("#type-filter");
const statusFilter = document.querySelector("#status-filter");

function populateTypes() {
  [...new Set(assets.map((asset) => asset.type))].sort().forEach((type) => {
    const option = document.createElement("option");
    option.value = type;
    option.textContent = type;
    typeFilter.append(option);
  });
}

function normalize(value) {
  return String(value || "").toLocaleLowerCase("nl").replace(/[^a-z0-9]/g, "");
}

function filteredAssets() {
  const query = searchInput.value.trim().toLocaleLowerCase("nl");
  const normalizedQuery = normalize(query);
  return assets.filter((asset) => {
    const haystack = `${asset.name} ${asset.neighborhood} ${asset.id}`.toLocaleLowerCase("nl");
    const idNorm = normalize(asset.id);
    const variants = [normalizedQuery, normalizedQuery.replace(/^brug/, "")];
    const matchesText = haystack.includes(query)
      || variants.some((v) => v.length >= 3 && (normalize(haystack).includes(v) || idNorm.includes(v)));
    return matchesText && (!typeFilter.value || asset.type === typeFilter.value) &&
      (!statusFilter.value || statusEn(asset.status) === statusFilter.value);
  });
}

function selectAsset(id) {
  document.querySelectorAll("[data-asset-id]").forEach((element) => {
    element.classList.toggle("selected", element.dataset.assetId === id);
  });
}

function renderTable(items) {
  rows.replaceChildren();
  items.forEach((asset) => {
    const row = document.createElement("tr");
    row.dataset.assetId = asset.id;
    row.tabIndex = 0;
    row.innerHTML = `
      <td><span class="asset-name">${asset.name}</span><span class="asset-id">${asset.id}</span></td>
      <td>${asset.type}</td>
      <td>${asset.neighborhood}</td>
      <td><span class="condition-score">${asset.condition === null ? "—" : asset.condition}<small>${asset.condition === null ? "" : " / 6"}</small></span></td>
      <td>${asset.inspection}</td>
      <td><span class="status-badge ${statusEn(asset.status)}"><i></i>${statusNames[statusEn(asset.status)]}</span></td>
      <td><a class="row-action" href="asset.html?id=${encodeURIComponent(asset.id)}" aria-label="Bekijk ${asset.name}">→</a></td>`;
    row.addEventListener("click", () => selectAsset(asset.id));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectAsset(asset.id);
      }
    });
    rows.append(row);
  });
  document.querySelector("#empty-state").hidden = items.length > 0;
  document.querySelector("#result-count").textContent = `${items.length} ${items.length === 1 ? "object" : "objecten"}`;
  document.querySelector("#table-summary").textContent = `Toont ${items.length} van ${assets.length} objecten`;
}

// Vaste geografische bounds van Amsterdam (WGS84) voor de schematische kaart,
// plus een calibratie-offset omdat de SVG-tekening niet lineair is.
const MAP_BOUNDS = { minLng: 4.68, maxLng: 5.08, minLat: 52.26, maxLat: 52.46 };
const MAP_OFFSET = { x: -6, y: 8 };

function mapPosition(asset) {
  const clamp = (value) => Math.min(100, Math.max(0, value));
  const x = clamp(((asset.lng - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)) * 100 + MAP_OFFSET.x);
  const y = clamp((1 - (asset.lat - MAP_BOUNDS.minLat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) * 100 + MAP_OFFSET.y);
  return { x, y };
}

function renderMarkers(items) {
  markers.replaceChildren();
  items.forEach((asset) => {
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = `map-marker ${statusEn(asset.status)}`;
    const { x, y } = mapPosition(asset);
    marker.style.left = `${x}%`;
    marker.style.top = `${y}%`;
    marker.dataset.assetId = asset.id;
    marker.setAttribute("aria-label", `${asset.name}: ${statusNames[statusEn(asset.status)]}`);
    marker.title = `${asset.name} · ${statusNames[statusEn(asset.status)]}`;
    marker.addEventListener("click", () => selectAsset(asset.id));
    markers.append(marker);
  });
}

function renderAttention() {
  const items = assets.filter((asset) => ["attention","critical"].includes(statusEn(asset.status)))
    .sort((a, b) => (statusEn(a.status) === statusEn(b.status) ? (b.condition||0) - (a.condition||0) : statusEn(a.status) === "critical" ? -1 : 1))
    .slice(0, 4);
  document.querySelector("#attention-count").textContent = assets.filter((asset) => statusEn(asset.status) === "critical").length;
  const list = document.querySelector("#attention-list");
  list.replaceChildren();
  items.forEach((asset) => {
    const button = document.createElement("button");
    button.className = "attention-item";
    button.dataset.assetId = asset.id;
    button.innerHTML = `<span class="attention-indicator ${statusEn(asset.status)}"></span>
      <span class="attention-copy"><strong>${asset.name}</strong><small>${asset.neighborhood}</small></span>
      <span class="attention-status ${statusEn(asset.status)}">${statusNames[statusEn(asset.status)]}</span>`;
    button.addEventListener("click", () => {
      window.location.href = `asset.html?id=${encodeURIComponent(asset.id)}`;
    });
    list.append(button);
  });
}

function renderMetrics() {
  const counts = assets.reduce((result, asset) => {
    const k = statusEn(asset.status);
    if (Object.hasOwn(result, k)) result[k] += 1;
    return result;
  }, { good: 0, attention: 0, critical: 0 });
  const unknownCount = assets.filter((asset) => statusEn(asset.status) === "unknown").length;
  document.querySelector("#metric-total").textContent = assets.length;
  document.querySelector("#metric-total-foot").textContent = unknownCount
    ? `${assets.length - unknownCount} met status · ${unknownCount} onbekend`
    : "In beheer in Amsterdam";
  document.querySelector("#metric-good").innerHTML = `${counts.good}<small> objecten</small>`;
  document.querySelector("#metric-attention").innerHTML = `${counts.attention}<small> objecten</small>`;
  document.querySelector("#metric-critical").innerHTML = `${counts.critical}<small> objecten</small>`;
}

function renderDeckExpansionAlert() {
  const alert = document.querySelector("#deck-expansion-alert");
  if (!alert) return;
  const state = getDeckExpansionAlarm();
  alert.classList.toggle("alarm", state.state === "alarm");
  alert.classList.toggle("normal", state.state === "normal");
  const message = document.querySelector("#deck-expansion-alert-message");
  message.textContent = state.state === "alarm"
    ? `ALARM · ${state.reading} mm (grens ${state.threshold} mm)`
    : state.state === "normal"
      ? `${state.reading} mm · onder grenswaarde ${state.threshold} mm`
      : "Sensordata of goedgekeurde alarmgrens niet ingesteld";
}

function renderWarrantyAlerts() {
  const list = document.querySelector("#warranty-alert-list");
  const count = document.querySelector("#warranty-alert-count");
  const status = document.querySelector("#warranty-alert-status");
  if (!list || !count || !status) return;
  try {
    const alerts = getWarrantyAlerts();
    count.textContent = alerts.length;
    list.replaceChildren();
    if (alerts.length === 0) {
      status.textContent = "Geen garantietermijnen die binnen 30 dagen verlopen.";
      return;
    }
    status.textContent = `Verlopen of verlopen binnen ${getWarrantyWarningDays()} dagen.`;
    alerts.forEach((record) => {
      const asset = assets.find((item) => item.id === record.assetId);
      const row = document.createElement("a");
      row.className = "warranty-alert-item";
      row.href = `documents.html?section=garantiebepalingen&id=${encodeURIComponent(record.assetId)}`;
      const copy = document.createElement("span");
      copy.className = "warranty-alert-copy";
      const title = document.createElement("strong");
      title.textContent = asset ? `${asset.name} · ${record.documentName}` : `${record.assetId} · ${record.documentName}`;
      const expiry = document.createElement("small");
      expiry.textContent = record.daysUntilExpiry < 0
        ? `Verlopen op ${record.endDate}`
        : record.daysUntilExpiry === 0
          ? "Verloopt vandaag"
          : `Verloopt over ${record.daysUntilExpiry} dagen · ${record.endDate}`;
      copy.append(title, expiry);
      const badge = document.createElement("span");
      badge.className = record.daysUntilExpiry <= 0 ? "warranty-alert-badge expired" : "warranty-alert-badge";
      badge.textContent = record.daysUntilExpiry <= 0 ? "Verlopen" : "Binnenkort";
      row.append(copy, badge);
      list.append(row);
    });
  } catch (error) {
    count.textContent = "!";
    status.textContent = error instanceof Error
      ? `Garantiewaarschuwingen niet beschikbaar: ${error.message}`
      : "Garantiewaarschuwingen niet beschikbaar.";
  }
}

function render() {
  const items = filteredAssets();
  renderTable(items);
  renderMarkers(items);
}

searchInput.addEventListener("input", render);
typeFilter.addEventListener("change", render);
statusFilter.addEventListener("change", render);
document.querySelector("#reset-filters").addEventListener("click", () => {
  searchInput.value = "";
  typeFilter.value = "";
  statusFilter.value = "";
  render();
});
document.querySelector("#export-button").addEventListener("click", () => {
  const headers = ["ID", "Naam", "Type", "Buurt", "Conditie", "Laatste inspectie", "Status", "Notitie"];
  const csvRows = filteredAssets().map((asset) => [
    asset.id, asset.name, asset.type, asset.neighborhood, asset.condition === null ? "Niet bekend" : `${asset.condition}/6`,
    asset.inspection, statusNames[statusEn(asset.status)], asset.note
  ]);
  const csv = [headers, ...csvRows].map((line) => line.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(";")).join("\n");
  const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "amsterdam-constructies-demo.csv";
  link.click();
  URL.revokeObjectURL(link.href);
});
[searchInput, typeFilter, statusFilter].forEach((control) => control.addEventListener("input", render));

populateTypes();
renderMetrics();
renderAttention();
render();
renderDeckExpansionAlert();
renderWarrantyAlerts();
