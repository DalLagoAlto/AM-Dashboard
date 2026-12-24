const assets = window.ASSETS;
const files = [];

function initializeSpecificationsPage() {
const assetId = new URLSearchParams(location.search).get("id") || "";
const asset = assetId
  ? assets.find((item) => item.id === assetId) || assets.find((item) => item.id.replace(/\D/g, "") === assetId.replace(/\D/g, ""))
  : null;
if (!asset) {
  document.title = "Asset niet gevonden | Amsterdam Assetmanagement";
  document.querySelector("#spec-title").textContent = "Asset niet gevonden";
  document.querySelector("#spec-subtitle").textContent = `Geen asset met ID ${assetId} in de huidige voorbeelddata.`;
  document.querySelector(".spec-layout").hidden = true;
  document.querySelector(".heading-actions").replaceChildren();
  return;
}

document.title = `Specificaties · ${asset.name} | Amsterdam Assetmanagement`;
document.querySelector("#spec-title").textContent = `Specificaties · ${asset.name}`;
document.querySelector("#spec-subtitle").textContent = `${asset.id} · ${asset.type} · ${asset.neighborhood}`;
document.querySelector("#asset-tab").href = `asset.html?id=${encodeURIComponent(asset.id)}`;
document.querySelectorAll('.sidebar .nav-link[href^="asset.html"]').forEach((link) => {
  link.href = `asset.html?id=${encodeURIComponent(asset.id)}`;
});
document.querySelectorAll('.sidebar .nav-link[href^="specifications.html"]').forEach((link) => {
  link.href = `specifications.html?id=${encodeURIComponent(asset.id)}`;
});
document.querySelectorAll('a[href^="sensors.html"]').forEach((link) => {
  link.href = `sensors.html?id=${encodeURIComponent(asset.id)}`;
});
document.querySelectorAll('.sidebar .nav-link[href^="documents.html"], .workspace-nav a[href^="documents.html"], .section-link[href^="documents.html"]').forEach((link) => {
  const section = new URLSearchParams(link.search).get("section") || "";
  link.search = `?section=${encodeURIComponent(section)}&id=${encodeURIComponent(asset.id)}`;
});

async function loadLocalFiles() {
  if (!asset) return;
  try {
    const response = await fetch("/api/local-documents?section=specificatie", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) return;
    const idDigits = asset.id.replace(/\D/g, "");
    for (const file of result.files || []) {
      const lower = file.name.toLowerCase();
      if (lower.includes(asset.id.toLowerCase()) || (idDigits.length >= 3 && lower.includes(idDigits)) || lower.includes(asset.name.toLowerCase())) {
        files.push({ id: crypto.randomUUID(), file: { name: file.name, size: file.size }, url: `/api/local-documents?section=specificatie&file=${encodeURIComponent(file.name)}`, source: "local" });
      }
    }
    renderFiles();
  } catch { /* map niet bereikbaar */ }
}

const input = document.querySelector("#pdf-files");
const list = document.querySelector("#document-list");
const preview = document.querySelector("#pdf-preview");
const previewTitle = document.querySelector("#pdf-preview-title");
const openLink = document.querySelector("#pdf-open-link");
const emptyPreview = document.querySelector("#pdf-empty");

function showPdf(fileEntry) {
  preview.src = fileEntry.url;
  preview.hidden = false;
  emptyPreview.hidden = true;
  previewTitle.textContent = fileEntry.file.name;
  openLink.href = fileEntry.url;
  openLink.hidden = false;
}

function renderFiles() {
  list.replaceChildren();
  document.querySelector("#pdf-count").textContent = files.length;
  if (files.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-documents";
    empty.innerHTML = "<span aria-hidden=\"true\">▧</span><strong>Nog geen PDF-bestanden</strong><small>Voeg een bestand toe om de specificaties hier te bekijken.</small>";
    list.append(empty);
    return;
  }
  files.forEach((entry) => {
    const button = document.createElement("button");
    button.className = "document-item";
    button.type = "button";
    button.dataset.fileId = entry.id;
    const icon = document.createElement("span");
    icon.className = "pdf-icon";
    icon.textContent = "PDF";
    const copy = document.createElement("span");
    copy.className = "document-copy";
    const name = document.createElement("strong");
    name.textContent = entry.file.name;
    const size = document.createElement("small");
    size.textContent = `${(entry.file.size / 1024).toFixed(0)} KB`;
    copy.append(name, size);
    button.append(icon, copy);
    button.addEventListener("click", () => showPdf(entry));
    list.append(button);
  });
  showPdf(files.at(-1));
}

input.addEventListener("change", () => {
  const selected = [...input.files];
  const invalid = selected.find((file) => file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf"));
  if (invalid) {
    input.setCustomValidity(`${invalid.name} is geen PDF-bestand.`);
    input.reportValidity();
    input.setCustomValidity("");
    input.value = "";
    return;
  }
  for (const file of selected) {
    files.push({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) });
  }
  input.value = "";
  renderFiles();
});
loadLocalFiles();
}

initializeSpecificationsPage();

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
