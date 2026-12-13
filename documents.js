const sections = {
  bestekken: {
    title: "Bestekken",
    description: "Contractstukken, uitvoeringsbestekken en bijbehorende documenten."
  },
  garantiebepalingen: {
    title: "Garantiebepalingen",
    description: "Garantiedocumenten en voorwaarden voor deze asset."
  },
  meldingen: {
    title: "Meldingen",
    description: "Meldingen, storingen en opvolging bij deze asset."
  },
  hoeveelhedenstaten: {
    title: "Hoeveelhedenstaten",
    description: "Hoeveelheden, meetstaten en calculatiebijlagen."
  },
  materiaalonderzoek: {
    title: "Materiaalonderzoek",
    description: "Materiaalonderzoeken en laboratoriumrapporten."
  },
  inspectierapporten: {
    title: "Inspectierapporten",
    description: "Inspectieverslagen en bijbehorende PDF-bijlagen."
  }
};

const params = new URLSearchParams(location.search);
const sectionKey = params.get("section");
const section = sections[sectionKey];
const assetId = params.get("id") || window.ASSETS[0].id;
const asset = window.ASSETS.find((item) => item.id === assetId);
const files = [];

if (!section || !asset) {
  document.querySelector(".spec-layout").hidden = true;
  document.querySelector(".heading-actions").replaceChildren();
  document.querySelector("#document-title").textContent = !section ? "Documentcategorie niet gevonden" : "Asset niet gevonden";
  document.querySelector("#document-subtitle").textContent = !section
    ? "Kies een documentcategorie via de navigatie."
    : `Geen asset met ID ${assetId} in de huidige voorbeelddata.`;
} else {
  document.title = `${section.title} · ${asset.name} | Amsterdam Assetmanagement`;
  document.querySelector("#document-breadcrumb").textContent = section.title;
  document.querySelector("#document-title").textContent = section.title;
  document.querySelector("#document-subtitle").textContent = `${asset.name} · ${asset.id} · ${asset.neighborhood}`;
  document.querySelector("#document-list-title").textContent = section.title;
  document.querySelector("#document-list-subtitle").textContent = section.description;
  document.querySelector("#pdf-preview").title = `${section.title} voor ${asset.name}`;

  document.querySelectorAll(".section-link").forEach((link) => {
    const active = link.dataset.section === sectionKey;
    link.classList.toggle("active", active);
    link.href = `documents.html?section=${encodeURIComponent(link.dataset.section)}&id=${encodeURIComponent(asset.id)}`;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.querySelectorAll('.sidebar .nav-link[href^="asset.html"]').forEach((link) => {
    link.href = `asset.html?id=${encodeURIComponent(asset.id)}`;
  });
  document.querySelectorAll('.sidebar .nav-link[href^="specifications.html"]').forEach((link) => {
    link.href = `specifications.html?id=${encodeURIComponent(asset.id)}`;
  });

  const input = document.querySelector("#document-files");
  const list = document.querySelector("#document-list");
  const preview = document.querySelector("#pdf-preview");
  const previewTitle = document.querySelector("#pdf-preview-title");
  const openLink = document.querySelector("#pdf-open-link");
  const emptyPreview = document.querySelector("#pdf-empty");

  function showPdf(entry) {
    preview.src = entry.url;
    preview.hidden = false;
    emptyPreview.hidden = true;
    previewTitle.textContent = entry.file.name;
    openLink.href = entry.url;
    openLink.hidden = false;
  }

  function renderFiles() {
    list.replaceChildren();
    document.querySelector("#document-count").textContent = files.length;
    if (files.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-documents";
      empty.innerHTML = "<span aria-hidden=\"true\">▧</span><strong>Nog geen PDF-bestanden</strong><small>Voeg een bestand toe om het hier te bekijken.</small>";
      list.append(empty);
      return;
    }

    for (const entry of files) {
      const button = document.createElement("button");
      button.className = "document-item";
      button.type = "button";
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
    }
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
      files.push({ file, url: URL.createObjectURL(file) });
    }
    input.value = "";
    renderFiles();
  });

  window.addEventListener("pagehide", () => {
    for (const entry of files) URL.revokeObjectURL(entry.url);
  }, { once: true });
}
