const assets = window.ASSETS;
const files = [];

function initializeSpecificationsPage() {
const assetId = new URLSearchParams(location.search).get("id") || assets[0].id;
const asset = assets.find((item) => item.id === assetId);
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
}

initializeSpecificationsPage();
