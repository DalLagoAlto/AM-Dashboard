import { getDeckExpansionAlarm, getDeckExpansionThreshold, sensorChannels, setDeckExpansionThreshold } from "./sensor-state.js";

const assets = window.ASSETS;
const params = new URLSearchParams(location.search);
const assetId = params.get("id") || assets[0].id;
const asset = assets.find((item) => item.id === assetId);
document.querySelectorAll('.sidebar .nav-link[href^="documents.html"], .workspace-nav a[href^="documents.html"], .section-link[href^="documents.html"]').forEach((link) => {
  const section = new URLSearchParams(link.search).get("section") || "";
  link.search = `?section=${encodeURIComponent(section)}&id=${encodeURIComponent(asset.id)}`;
});

if (asset) {
  document.title = `Sensordata · ${asset.name} | Amsterdam Assetmanagement`;
  document.querySelector("#sensor-title").textContent = `Sensordata · ${asset.name}`;
  document.querySelector("#sensor-subtitle").textContent = `${asset.id} · ${asset.type} · ${asset.neighborhood}`;
  document.querySelectorAll(".asset-link").forEach((link) => {
    link.href = `asset.html?id=${encodeURIComponent(asset.id)}`;
  });
  document.querySelectorAll(".specifications-link").forEach((link) => {
    link.href = `specifications.html?id=${encodeURIComponent(asset.id)}`;
  });
} else {
  document.querySelector("#sensor-title").textContent = "Asset niet gevonden";
  document.querySelector("#sensor-subtitle").textContent = `Geen asset met ID ${assetId} in de huidige voorbeelddata.`;
}

const grid = document.querySelector("#sensor-grid");
for (const channel of sensorChannels) {
  const card = document.createElement("article");
  card.className = "sensor-card";
  if (channel.id === "deck-expansion") card.classList.add("deck-expansion-card");
  const heading = document.createElement("h3");
  heading.textContent = channel.name;
  const value = document.createElement("strong");
  value.className = "sensor-value";
  value.textContent = "—";
  const unit = document.createElement("span");
  unit.className = "sensor-unit";
  unit.textContent = channel.unit || "Eenheid niet ingesteld";
  const status = document.createElement("small");
  status.className = "sensor-reading-status";
  status.textContent = "Geen meetdata";
  card.append(heading, value, unit, status);
  grid.append(card);
}

const thresholdInput = document.querySelector("#threshold-input");
const storedThreshold = getDeckExpansionThreshold();
if (storedThreshold !== null) thresholdInput.value = storedThreshold;

function renderAlarmState() {
  const alarm = getDeckExpansionAlarm();
  const panel = document.querySelector("#sensor-status-panel");
  const title = document.querySelector("#sensor-alarm-title");
  const message = document.querySelector("#sensor-alarm-message");
  const card = document.querySelector(".deck-expansion-card");
  panel.classList.toggle("alarm", alarm.state === "alarm");
  panel.classList.toggle("normal", alarm.state === "normal");
  card.classList.toggle("alarm", alarm.state === "alarm");
  if (alarm.state === "alarm") {
    title.textContent = "Alarm: grenswaarde overschreden";
    message.textContent = `${alarm.reading} mm gemeten · grenswaarde ${alarm.threshold} mm`;
  } else if (alarm.state === "normal") {
    title.textContent = "Brugdekuitzetting binnen grens";
    message.textContent = `${alarm.reading} mm gemeten · grenswaarde ${alarm.threshold} mm`;
  } else {
    title.textContent = "Alarm niet actief";
    message.textContent = alarm.threshold === null
      ? "Goedgekeurde alarmgrens of actuele sensordata ontbreekt. Er wordt geen meetwaarde verondersteld."
      : `Grenswaarde ${alarm.threshold} mm opgeslagen; er is nog geen actuele sensorwaarde.`;
  }
}

document.querySelector("#threshold-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const value = thresholdInput.value.trim();
  const feedback = document.querySelector("#threshold-feedback");
  if (value === "" || !Number.isFinite(Number(value)) || Number(value) < 0) {
    feedback.textContent = "Vul een geldige, niet-negatieve grenswaarde in millimeters in.";
    feedback.className = "threshold-feedback error";
    return;
  }
  try {
    setDeckExpansionThreshold(Number(value));
    feedback.textContent = "Goedgekeurde grenswaarde lokaal opgeslagen op dit apparaat.";
    feedback.className = "threshold-feedback success";
    renderAlarmState();
  } catch (error) {
    feedback.textContent = error instanceof Error ? error.message : "De grenswaarde kon niet worden opgeslagen.";
    feedback.className = "threshold-feedback error";
  }
});

renderAlarmState();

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
