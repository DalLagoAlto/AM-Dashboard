const round = (value, digits = 6) => Number(value.toFixed(digits));
// Imports the official City of Amsterdam "civiele constructies" dataset (bridges)
// from the Datapunt API and regenerates assets.js with real WGS84 coordinates.
// Usage: npm run import:assets
import { writeFile } from "node:fs/promises";
import proj4 from "proj4";

const API_BASE = "https://api.data.amsterdam.nl/v1/civieleconstructies/brug";
const PAGE_SIZE = 500;

proj4.defs(
  "EPSG:28992",
  "+proj=sterea +lat_0=52.15616055555555 +lon_0=5.38763888888889 +k=0.9999079 +x_0=155000 +y_0=463000 +ellps=bessel +towgs84=565.417,50.3319,465.552,-0.398957,0.343988,-1.8774,4.0725 +units=m +no_defs"
);
const rdToWgs84 = (x, y) => {
  const [lng, lat] = proj4("EPSG:28992", "EPSG:4326", [x, y]);
  return { lat, lng };
};

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const header = rows[0];
  return rows.slice(1).map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ""])));
}

function polygonRing(wkt) {
  const match = wkt.match(/POLYGON\s*\(\(([^)]+)\)\)/i);
  if (!match) return null;
  return match[1].trim().split(",").map((pair) => pair.trim().split(/\s+/).map(Number));
}

function simplifyRing(points, maxPoints = 60) {
  if (points.length <= maxPoints) return points;
  const step = Math.ceil(points.length / maxPoints);
  return points.filter((_, index) => index % step === 0);
}

function polygonCentroid(wkt) {
  const ring = polygonRing(wkt);
  if (!ring) return null;
  const sum = ring.reduce((acc, [x, y]) => ({ x: acc.x + x, y: acc.y + y }), { x: 0, y: 0 });
  return { x: sum.x / ring.length, y: sum.y / ring.length };
}

async function fetchAllBridges() {
  const bridges = [];
  for (let page = 1; ; page++) {
    const url = `${API_BASE}?_format=csv&_pageSize=${PAGE_SIZE}&page=${page}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`API request failed: ${response.status} ${url}`);
    const rows = parseCsv(await response.text());
    if (rows.length === 0) break;
    bridges.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return bridges;
}

const bridges = await fetchAllBridges();
if (bridges.length === 0) throw new Error("Geen bruggen ontvangen van de API.");

// Exacte bruglocaties uit OpenStreetMap: brug-ways met bridge:ref (Amsterdamse
// brugnummer, matcht met het nummer in objectnummer zoals BRU0242 -> 242) of name.
// Valt terug op het polygoon-zwaartepunt uit de gemeente-data.
async function fetchOsmBridgeCenters() {
  const query = '[out:json][timeout:120];way["bridge"](52.26,4.68,52.46,5.08);out center tags;';
  const endpoints = [
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter"
  ];
  for (const endpoint of endpoints) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body: new URLSearchParams({ data: query })
        });
        if (!response.ok) throw new Error(`Overpass ${response.status}`);
        const data = await response.json();
        const byRef = new Map();
        const byName = new Map();
        for (const element of data.elements ?? []) {
          if (!element.center) continue;
          const point = { lat: element.center.lat, lng: element.center.lon };
          const ref = element.tags?.["bridge:ref"];
          if (ref) byRef.set(String(ref).trim(), point);
          const name = element.tags?.name;
          if (name) byName.set(normalizeName(name), point);
        }
        return { byRef, byName };
      } catch (error) {
        console.warn(`Overpass ${endpoint} poging ${attempt} mislukt: ${error.message}`);
        await new Promise((resolve) => setTimeout(resolve, 5000 * attempt));
      }
    }
  }
  console.warn("OSM-bridge data niet beschikbaar; val terug op polygoon-centroids.");
  return { byRef: new Map(), byName: new Map() };
}

function normalizeName(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function bridgeRefFromObjectnummer(objectnummer) {
  const match = String(objectnummer || "").match(/(\d+)\s*$/);
  return match ? String(Number(match[1])) : null;
}

const osm = await fetchOsmBridgeCenters();

const located = [];
let osmMatched = 0;
for (const bridge of bridges) {
  const ref = bridgeRefFromObjectnummer(bridge.objectnummer);
  const point = (ref && osm.byRef.get(ref)) || osm.byName.get(normalizeName(bridge.objectnaam || ""));
  if (point) {
    osmMatched++;
    located.push({ bridge, lat: point.lat, lng: point.lng });
    continue;
  }
  const centroid = polygonCentroid(bridge.geometrie || "");
  if (!centroid || !Number.isFinite(centroid.x) || !Number.isFinite(centroid.y)) continue;
  const { lat, lng } = rdToWgs84(centroid.x, centroid.y);
  const ring = polygonRing(bridge.geometrie || "");
  const shape = ring
    ? simplifyRing(ring).map(([x, y]) => { const p = rdToWgs84(x, y); return [round(p.lat, 7), round(p.lng, 7)]; })
    : null;
  located.push({ bridge, lat, lng, shape });
}
console.log(`OSM-match: ${osmMatched} van ${bridges.length} bruggen exact; rest via polygoon-centroid.`);

const lats = located.map((item) => item.lat);
const lngs = located.map((item) => item.lng);
const minLat = Math.min(...lats);
const maxLat = Math.max(...lats);
const minLng = Math.min(...lngs);
const maxLng = Math.max(...lngs);

const assets = located
  .map(({ bridge, lat, lng, shape }) => ({
    id: bridge.objectnummer || `BRU-${bridge.id}`,
    name: bridge.objectnaam || bridge.objectnummer || `Brug ${bridge.id}`,
    type: "Brug",
    neighborhood: bridge.beheergebied || "Onbekend",
    inspection: "Niet geregistreerd",
    condition: null,
    status: "unknown",
    x: Math.round(((lng - minLng) / (maxLng - minLng || 1)) * 100),
    y: Math.round((1 - (lat - minLat) / (maxLat - minLat || 1)) * 100),
    lat: round(lat),
    lng: round(lng),
    ...(shape ? { shape } : {}),
    note: `${bridge.type || "Brug"}${bridge.materiaal ? ` · materiaal: ${bridge.materiaal}` : ""}`
  }))
  .sort((a, b) => a.id.localeCompare(b.id, "nl", { numeric: true }));

const output = `// Generated from the City of Amsterdam Datapunt API (dataset "civiele constructies", table "brug")\n// Source: https://api.data.amsterdam.nl/v1/civieleconstructies/brug (WGS84 centroids of RD geometries)\n// Regenerate with: npm run import:assets\nwindow.ASSETS = ${JSON.stringify(assets, null, 2)};\n`;
await writeFile(new URL("../assets.js", import.meta.url), output);
console.log(`assets.js geschreven met ${assets.length} bruggen (${located.length} met geometrie).`);
