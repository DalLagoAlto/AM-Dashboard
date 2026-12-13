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
const spreadsheetOnly = sectionKey === "hoeveelhedenstaten";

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
  const uploadLabel = input.parentElement;

  if (spreadsheetOnly) {
    input.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    uploadLabel.firstChild.textContent = "Excel-bestand (.xlsx) toevoegen";
    document.querySelector("#document-list-subtitle").textContent = "Excel-bestanden (.xlsx) bij deze asset";
    document.querySelector("#pdf-preview-title").textContent = "Excel-bestand";
    document.querySelector("#pdf-empty strong").textContent = "Selecteer een Excel-bestand";
    document.querySelector("#pdf-empty small").textContent = "Excel-bestanden worden niet direct in deze pagina weergegeven.";
  }

  function showDocument(entry) {
    previewTitle.textContent = entry.file.name;
    openLink.href = entry.url;
    if (spreadsheetOnly) {
      preview.hidden = true;
      emptyPreview.hidden = false;
      emptyPreview.querySelector("strong").textContent = "Excel-bestand toegevoegd";
      emptyPreview.querySelector("small").textContent = "Download het bestand om de hoeveelhedenstaat te openen.";
      openLink.download = entry.file.name;
      openLink.target = "_self";
      openLink.textContent = "Download Excel-bestand ↓";
    } else {
      preview.src = entry.url;
      preview.hidden = false;
      emptyPreview.hidden = true;
      openLink.removeAttribute("download");
      openLink.target = "_blank";
      openLink.textContent = "Open in nieuw tabblad ↗";
    }
    openLink.hidden = false;
  }

  function renderFiles() {
    list.replaceChildren();
    document.querySelector("#document-count").textContent = files.length;
    if (files.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-documents";
      empty.innerHTML = spreadsheetOnly
        ? "<span aria-hidden=\"true\">▧</span><strong>Nog geen Excel-bestanden</strong><small>Voeg een .xlsx-bestand toe om het hier klaar te zetten.</small>"
        : "<span aria-hidden=\"true\">▧</span><strong>Nog geen PDF-bestanden</strong><small>Voeg een bestand toe om het hier te bekijken.</small>";
      list.append(empty);
      return;
    }

    for (const entry of files) {
      const button = document.createElement("button");
      button.className = "document-item";
      button.type = "button";
      const icon = document.createElement("span");
      icon.className = spreadsheetOnly ? "xlsx-icon" : "pdf-icon";
      icon.textContent = spreadsheetOnly ? "XLSX" : "PDF";
      const copy = document.createElement("span");
      copy.className = "document-copy";
      const name = document.createElement("strong");
      name.textContent = entry.file.name;
      const size = document.createElement("small");
      size.textContent = `${(entry.file.size / 1024).toFixed(0)} KB`;
      copy.append(name, size);
      button.append(icon, copy);
      button.addEventListener("click", () => showDocument(entry));
      list.append(button);
    }
    showDocument(files.at(-1));
  }

  input.addEventListener("change", () => {
    const selected = [...input.files];
    const invalid = selected.find((file) => spreadsheetOnly
      ? !file.name.toLowerCase().endsWith(".xlsx")
      : file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf"));
    if (invalid) {
      input.setCustomValidity(spreadsheetOnly
        ? `${invalid.name} is geen .xlsx-bestand.`
        : `${invalid.name} is geen PDF-bestand.`);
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

  renderFiles();

  window.addEventListener("pagehide", () => {
    for (const entry of files) URL.revokeObjectURL(entry.url);
  }, { once: true });
}
