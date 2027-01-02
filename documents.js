import { extractWarrantyDates, getWarrantyRecords, saveWarrantyRecords } from "./warranty.js";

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
    title: "Materialen paspoort",
    description: "Hoeveelheden, meetstaten en calculatiebijlagen."
  },
  materiaalonderzoek: {
    title: "Materiaalonderzoek",
    description: "Materiaalonderzoeken en laboratoriumrapporten."
  },
  inspectierapporten: {
    title: "Inspectierapporten",
    description: "Inspectieverslagen en bijbehorende PDF-bijlagen."
  },
  tekeningen: {
    title: "Tekeningen",
    description: "Tekeningen en revisietekeningen per brug."
  },
  satbestanden: {
    title: "SAT-Protocollen",
    description: "SAT-protocollen per brug."
  },
  specificatie: {
    title: "Specificaties",
    description: "Technische specificaties per brug."
  },
  afgegevenvergunningen: {
    title: "Afgegeven Vergunningen",
    description: "Historische vergunningen en bijbehorende foto's."
  }
};

const params = new URLSearchParams(location.search);
const sectionKey = params.get("section");
const section = sections[sectionKey];
const assetId = params.get("id") || "";
const asset = assetId ? window.ASSETS.find((item) => item.id === assetId)
  || window.ASSETS.find((item) => item.id.replace(/\D/g, "") === assetId.replace(/\D/g, ""))
  : null;
let uploadedFiles = [];
let tabletFiles = [];
const spreadsheetOnly = sectionKey === "hoeveelhedenstaten";

const uploadDbName = "am-dashboard-uploads";
const uploadStoreName = "files";

function openUploadDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(uploadDbName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(uploadStoreName, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function saveUploadedFile(section, file) {
  return openUploadDb()
    .then((db) => new Promise((resolve, reject) => {
      const transaction = db.transaction(uploadStoreName, "readwrite");
      transaction.objectStore(uploadStoreName).put({
        id: `${section}:${file.name}`,
        section,
        name: file.name,
        size: file.size,
        type: file.type,
        blob: file
      });
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => { db.close(); reject(transaction.error); };
    }))
    .catch(() => {});
}

async function loadUploadedFiles(section) {
  try {
    const db = await openUploadDb();
    const records = await new Promise((resolve, reject) => {
      const transaction = db.transaction(uploadStoreName, "readonly");
      const request = transaction.objectStore(uploadStoreName).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return records
      .filter((record) => record.section === section && record.blob)
      .map((record) => ({
        name: record.name,
        size: record.size,
        url: URL.createObjectURL(record.blob),
        source: "browser"
      }));
  } catch {
    return [];
  }
}

if (!section || (assetId && !asset)) {
  document.querySelector(".spec-layout").hidden = true;
  document.querySelector(".heading-actions").replaceChildren();
  document.querySelector("#document-title").textContent = !section ? "Documentcategorie niet gevonden" : "Asset niet gevonden";
  document.querySelector("#document-subtitle").textContent = !section
    ? "Kies een documentcategorie via de navigatie."
    : `Geen asset met ID ${assetId} in de huidige voorbeelddata.`;
} else {
  document.title = `${section.title}${asset ? ` · ${asset.name}` : ""} | Amsterdam Assetmanagement`;
  document.querySelector("#document-breadcrumb").textContent = section.title;
  document.querySelector("#document-title").textContent = section.title;
  document.querySelector("#document-subtitle").textContent = asset ? `${asset.name} · ${asset.id} · ${asset.neighborhood}` : section.description;
  document.querySelector("#document-list-title").textContent = section.title;
  document.querySelector("#document-list-subtitle").textContent = section.description;
  document.querySelector("#pdf-preview").title = asset ? `${section.title} voor ${asset.name}` : section.title;

  document.querySelectorAll(".section-link").forEach((link) => {
    const active = link.dataset.section === sectionKey;
    link.classList.toggle("active", active);
    link.href = `documents.html?section=${encodeURIComponent(link.dataset.section)}${assetId ? `&id=${encodeURIComponent(assetId)}` : ""}`;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.querySelectorAll('.sidebar .nav-link[href^="specifications.html"], .workspace-nav a[href^="specifications.html"]').forEach((link) => {
    link.search = `?id=${encodeURIComponent(assetId)}`;
  });
  if (asset) {
    document.querySelectorAll('.sidebar .nav-link[href^="asset.html"]').forEach((link) => {
      link.href = `asset.html?id=${encodeURIComponent(asset.id)}`;
    });
    document.querySelectorAll('.sidebar .nav-link[href^="specifications.html"]').forEach((link) => {
      link.href = `specifications.html?id=${encodeURIComponent(asset.id)}`;
    });
    document.querySelectorAll('.nav-link[href^="sensors.html"]').forEach((link) => {
      link.href = `sensors.html?id=${encodeURIComponent(asset.id)}`;
    });
    document.querySelectorAll('.workspace-nav a[href^="sensors.html"]').forEach((link) => {
      link.href = `sensors.html?id=${encodeURIComponent(asset.id)}`;
    });
    document.querySelectorAll('a[href^="vergunningen-check.html"]').forEach((link) => {
      link.href = `vergunningen-check.html?id=${encodeURIComponent(asset.id)}`;
    });
  }

  const input = document.querySelector("#document-files");
  const list = document.querySelector("#document-list");
  const preview = document.querySelector("#pdf-preview");
  const previewTitle = document.querySelector("#pdf-preview-title");
  const openLink = document.querySelector("#pdf-open-link");
  const emptyPreview = document.querySelector("#pdf-empty");
  const uploadLabel = input.parentElement;
  const localFolderStatus = document.querySelector("#local-folder-status");
  const refreshLocalFiles = document.querySelector("#refresh-local-files");
  const warrantyEditor = document.querySelector("#warranty-editor");
  const warrantyForm = document.querySelector("#warranty-form");
  const warrantyStatus = document.querySelector("#warranty-editor-status");
  const warrantyStartDate = document.querySelector("#warranty-start-date");
  const warrantyEndDate = document.querySelector("#warranty-end-date");
  const warrantySelectionStatus = document.querySelector("#warranty-selection-status");
  const warrantySaveButton = document.querySelector("#warranty-save-button");
  const isWarrantySection = sectionKey === "garantiebepalingen";
  let warrantySequence = 0;
  const selectedWarranties = new Map();

  function updateWarrantySelection() {
    const selectedCount = selectedWarranties.size;
    warrantySelectionStatus.textContent = selectedCount
      ? `${selectedCount} ${selectedCount === 1 ? "document geselecteerd" : "documenten geselecteerd"} voor deze garantietermijn.`
      : "Vink documenten aan om dezelfde periode op meerdere garanties toe te passen.";
    warrantySaveButton.disabled = selectedCount === 0;
  }

  if (warrantyEditor) warrantyEditor.hidden = !isWarrantySection;

  if (spreadsheetOnly) {
    input.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    uploadLabel.firstChild.textContent = "Excel-bestand (.xlsx) toevoegen";
    document.querySelector("#document-list-subtitle").textContent = "Excel-bestanden (.xlsx) bij deze asset";
    document.querySelector("#pdf-preview-title").textContent = "Excel-bestand";
    document.querySelector("#pdf-empty strong").textContent = "Selecteer een Excel-bestand";
    document.querySelector("#pdf-empty small").textContent = "Excel-bestanden worden in het voorbeeld als tabel weergegeven.";
  }
  if (sectionKey === "afgegevenvergunningen") {
    input.accept = "application/pdf,.pdf,image/*";
    uploadLabel.firstChild.textContent = "Vergunning of foto toevoegen";
    document.querySelector("#document-list-subtitle").textContent = "PDF-vergunningen en foto's bij deze asset";
  }

  let previewSequence = 0;
  let activeDocumentKey = "";

  function documentKey(entry) {
    return `${entry.source}:${entry.name}:${entry.size}`;
  }

  async function renderPdfPages(entry, sequence) {
    const [{ getDocument, GlobalWorkerOptions }, workerModule] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url")
    ]);
    GlobalWorkerOptions.workerSrc = workerModule.default;
    const response = await fetch(entry.url);
    if (!response.ok) throw new Error(`PDF ophalen mislukt (${response.status}).`);
    const data = new Uint8Array(await response.arrayBuffer());
    const pdf = await getDocument({ data }).promise;
    if (sequence !== previewSequence) return;
    const maxPages = Math.min(pdf.numPages, 25);
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
      if (sequence !== previewSequence) return;
      const page = await pdf.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min((preview.clientWidth || 600) / baseViewport.width, 2) * (window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      preview.append(canvas);
      await page.render({ canvasContext: canvas.getContext("2d"), canvas, viewport }).promise;
      page.cleanup();
    }
  }

  async function extractPdfText(entry) {
    const [{ getDocument, GlobalWorkerOptions }, workerModule] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url")
    ]);
    GlobalWorkerOptions.workerSrc = workerModule.default;
    const response = await fetch(entry.url);
    if (!response.ok) throw new Error(`PDF ophalen mislukt (${response.status}).`);
    const pdf = await getDocument({ data: new Uint8Array(await response.arrayBuffer()) }).promise;
    const pages = [];
    try {
      for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, 25); pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        pages.push(content.items.map((item) => item.str).join(" "));
        page.cleanup();
      }
    } finally {
      await pdf.destroy();
    }
    return pages.join("\n");
  }

  async function prepareWarrantyEditor(entry) {
    if (!isWarrantySection) return;
    const sequence = ++warrantySequence;
    if (!entry.name.toLowerCase().endsWith(".pdf")) {
      warrantyEditor.hidden = true;
      return;
    }
    warrantyEditor.hidden = false;
    warrantyForm.hidden = true;
    warrantyStatus.className = "warranty-editor-status";
    const recordAsset = asset || window.ASSETS.find((candidate) => fileMatchesAssetFor(candidate, entry.name));
    if (!recordAsset) {
      warrantyStatus.textContent = "Koppel deze PDF aan een asset door de garantiebepalingen vanuit de assetpagina te openen.";
      return;
    }
    warrantyStatus.textContent = "Garantiedatums uit de PDF lezen...";
    warrantyStartDate.value = "";
    warrantyEndDate.value = "";

    try {
      const records = getWarrantyRecords();
      const saved = records.find((item) => item.assetId === recordAsset.id && item.documentName === entry.name);
      if (saved && saved.fileSize === entry.size) {
        warrantyStartDate.value = saved.startDate;
        warrantyEndDate.value = saved.endDate;
        warrantyStatus.textContent = "Opgeslagen garantietermijn geladen. Pas datums aan als het document is gewijzigd.";
      } else {
        const dates = extractWarrantyDates(await extractPdfText(entry));
        if (sequence !== warrantySequence) return;
        warrantyStartDate.value = dates.startDate;
        warrantyEndDate.value = dates.endDate;
        warrantyStatus.textContent = dates.startDate || dates.endDate
          ? "Mogelijke datums gevonden. Controleer en corrigeer ze voordat je opslaat."
          : "Geen betrouwbare datums met labels gevonden. Vul de datums handmatig in.";
      }
    } catch (error) {
      if (sequence !== warrantySequence) return;
      warrantyStatus.textContent = error instanceof Error
        ? `PDF lezen mislukt: ${error.message} Vul de datums handmatig in.`
        : "PDF lezen mislukt. Vul de datums handmatig in.";
    } finally {
      if (sequence === warrantySequence) warrantyForm.hidden = false;
    }
  }

  if (isWarrantySection) {
    warrantyForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (selectedWarranties.size === 0) {
        warrantyStatus.textContent = "Vink minimaal één garantiedocument aan.";
        return;
      }
      try {
        const updates = [...selectedWarranties.values()].map(({ entry, recordAsset }) => ({
          assetId: recordAsset.id,
          documentName: entry.name,
          startDate: warrantyStartDate.value,
          endDate: warrantyEndDate.value,
          fileSize: entry.size
        }));
        saveWarrantyRecords(updates);
        warrantyStatus.className = "warranty-editor-status success";
        warrantyStatus.textContent = `Dezelfde garantietermijn is opgeslagen voor ${updates.length} ${updates.length === 1 ? "document" : "documenten"}. Het dashboard waarschuwt vanaf 30 dagen voor afloop.`;
      } catch (error) {
        warrantyStatus.className = "warranty-editor-status error";
        warrantyStatus.textContent = error instanceof Error ? error.message : "De garantietermijn kon niet worden opgeslagen.";
      }
    });
    updateWarrantySelection();
  }

  async function renderSpreadsheet(entry, sequence) {
    const materials = await import("./materials.js");
    const response = await fetch(entry.url);
    if (!response.ok) throw new Error(`Excel-bestand ophalen mislukt (${response.status}).`);
    const data = await response.arrayBuffer();
    if (sequence !== previewSequence) return;
    materials.renderMaterialsTable(preview, await materials.mapXlsxToColumns(data));
  }

  function showDocument(entry) {
    const extension = entry.name.split(".").at(-1).toLowerCase();
    const isPdf = extension === "pdf";
    const isImage = ["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(extension);
    const isSpreadsheet = entry.name.toLowerCase().endsWith(".xlsx");
    const sequence = ++previewSequence;
    activeDocumentKey = documentKey(entry);
    void prepareWarrantyEditor(entry);
    previewTitle.textContent = entry.name;
    openLink.href = entry.url;
    if (isSpreadsheet || isPdf || isImage) {
      preview.replaceChildren();
      preview.hidden = false;
      emptyPreview.hidden = true;
      openLink.removeAttribute("download");
      openLink.target = "_blank";
      openLink.textContent = isSpreadsheet ? "Open in nieuw tabblad ↗" : isImage ? "Open afbeelding ↗" : "Open in nieuw tabblad ↗";
      const loading = document.createElement("small");
      loading.textContent = isSpreadsheet ? "Excel-bestand lezen..." : isImage ? "" : "PDF renderen...";
      if (isImage) {
        const image = document.createElement("img");
        image.src = entry.url;
        image.alt = entry.name;
        preview.append(image);
      } else {
        preview.append(loading);
        const render = isSpreadsheet ? renderSpreadsheet : renderPdfPages;
        render(entry, sequence).catch((error) => {
          if (sequence !== previewSequence) return;
          preview.replaceChildren();
          const message = document.createElement("small");
          message.textContent = error instanceof Error ? `Kon niet worden weergegeven: ${error.message}` : "Kon niet worden weergegeven.";
          preview.append(message);
        });
      }
    } else {
      preview.hidden = true;
      emptyPreview.hidden = false;
      emptyPreview.querySelector("strong").textContent = "Bestand geselecteerd";
      emptyPreview.querySelector("small").textContent = "Download het bestand om te openen.";
      openLink.download = entry.name;
      openLink.target = "_self";
      openLink.textContent = "Download bestand ↓";
    }
    openLink.hidden = false;
  }

  function fileMatchesAsset(name) {
    return fileMatchesAssetFor(asset, name);
  }

  function fileMatchesAssetFor(candidate, name) {
    if (!candidate) return false;
    const lower = name.toLowerCase();
    const idDigits = candidate.id.replace(/\D/g, "");
    return lower.includes(candidate.id.toLowerCase())
      || (idDigits.length >= 3 && lower.includes(idDigits))
      || (candidate.name && lower.includes(candidate.name.toLowerCase()));
  }

  function renderFiles() {
    list.replaceChildren();
    const all = [...tabletFiles, ...uploadedFiles];
    const explicitAsset = params.get("id") && asset;
    const allFiles = explicitAsset ? all.filter((entry) => fileMatchesAsset(entry.name)) : all;
    if (isWarrantySection) {
      const availableKeys = new Set(allFiles.flatMap((entry) => {
        if (!entry.name.toLowerCase().endsWith(".pdf")) return [];
        const recordAsset = asset || window.ASSETS.find((candidate) => fileMatchesAssetFor(candidate, entry.name));
        return recordAsset ? [`${recordAsset.id}\0${entry.name}`] : [];
      }));
      for (const key of selectedWarranties.keys()) {
        if (!availableKeys.has(key)) selectedWarranties.delete(key);
      }
      updateWarrantySelection();
    }
    if (explicitAsset) document.querySelector("#document-list-subtitle").textContent = `Bestanden voor ${asset.name} (${asset.id})`;
    document.querySelector("#document-count").textContent = allFiles.length;
    if (allFiles.length === 0) {
      if (isWarrantySection) {
        warrantySequence += 1;
        warrantyEditor.hidden = true;
      }
      activeDocumentKey = "";
      const empty = document.createElement("div");
      empty.className = "empty-documents";
      empty.innerHTML = spreadsheetOnly
        ? "<span aria-hidden=\"true\">▧</span><strong>Nog geen Excel-bestanden</strong><small>Voeg een .xlsx-bestand toe of koppel de map.</small>"
        : "<span aria-hidden=\"true\">▧</span><strong>Nog geen documenten</strong><small>Voeg een bestand toe of koppel de map.</small>";
      list.append(empty);
      return;
    }

    for (const entry of allFiles) {
      const isSpreadsheet = entry.name.toLowerCase().endsWith(".xlsx");
      const extension = entry.name.split(".").at(-1).toLowerCase();
      const isPdf = extension === "pdf";
      const isImage = ["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(extension);
      const button = document.createElement("button");
      button.className = "document-item";
      button.type = "button";
      const icon = document.createElement("span");
      icon.className = isSpreadsheet ? "xlsx-icon" : isPdf ? "pdf-icon" : isImage ? "image-icon" : "pdf-icon";
      icon.textContent = isSpreadsheet ? "XLSX" : isPdf ? "PDF" : isImage ? "IMG" : "FILE";
      const copy = document.createElement("span");
      copy.className = "document-copy";
      const name = document.createElement("strong");
      name.textContent = entry.name;
      const size = document.createElement("small");
      size.textContent = `${(entry.size / 1024).toFixed(0)} KB${entry.source === "tablet" ? " · tablet" : ""}`;
      copy.append(name, size);
      button.append(icon, copy);
      button.addEventListener("click", () => showDocument(entry));
      if (isWarrantySection && isPdf) {
        const recordAsset = asset || window.ASSETS.find((candidate) => fileMatchesAssetFor(candidate, entry.name));
        if (recordAsset) {
          const row = document.createElement("div");
          row.className = "warranty-document-row";
          const label = document.createElement("label");
          label.className = "warranty-document-select";
          label.title = `Selecteer ${entry.name} voor dezelfde garantietermijn`;
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.checked = selectedWarranties.has(`${recordAsset.id}\0${entry.name}`);
          checkbox.setAttribute("aria-label", `Selecteer ${entry.name} voor dezelfde garantietermijn`);
          checkbox.addEventListener("change", () => {
            const key = `${recordAsset.id}\0${entry.name}`;
            if (checkbox.checked) selectedWarranties.set(key, { entry, recordAsset });
            else selectedWarranties.delete(key);
            updateWarrantySelection();
          });
          label.append(checkbox);
          row.append(label, button);
          list.append(row);
          continue;
        }
      }
      list.append(button);
    }
    const activeDocument = allFiles.find((entry) => documentKey(entry) === activeDocumentKey);
    if (!activeDocument) showDocument(allFiles.at(-1));
  }

  input.addEventListener("change", () => {
    const selected = [...input.files];
    const invalid = selected.find((file) => spreadsheetOnly
      ? !file.name.toLowerCase().endsWith(".xlsx")
      : sectionKey === "afgegevenvergunningen"
        ? !file.name.toLowerCase().endsWith(".pdf") && !file.type.startsWith("image/")
        : file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf"));
    if (invalid) {
      input.setCustomValidity(spreadsheetOnly
        ? `${invalid.name} is geen .xlsx-bestand.`
        : sectionKey === "afgegevenvergunningen"
          ? `${invalid.name} is geen PDF of afbeelding.`
          : `${invalid.name} is geen PDF-bestand.`);
      input.reportValidity();
      input.setCustomValidity("");
      input.value = "";
      return;
    }
    for (const file of selected) {
      const entry = {
        name: file.name,
        size: file.size,
        url: URL.createObjectURL(file),
        source: "browser"
      };
      const existing = uploadedFiles.findIndex((item) => item.name === file.name);
      if (existing !== -1) {
        URL.revokeObjectURL(uploadedFiles[existing].url);
        uploadedFiles[existing] = entry;
      } else {
        uploadedFiles.push(entry);
      }
      void saveUploadedFile(sectionKey, file);
    }
    input.value = "";
    renderFiles();
    renderIfcMaterials();
  });

  async function loadTabletFiles() {
    refreshLocalFiles.disabled = true;
    localFolderStatus.className = "local-folder-status";
    localFolderStatus.textContent = "Bestanden uit de map ophalen...";
    try {
      const response = await fetch(`/api/local-documents?section=${encodeURIComponent(sectionKey)}`, {
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Laden mislukt (${response.status}).`);
      tabletFiles = result.files.map((file) => ({ ...file, source: "tablet" }));
      localFolderStatus.className = "local-folder-status success";
      localFolderStatus.textContent = "";
    } catch (error) {
      tabletFiles = [];
      localFolderStatus.className = "local-folder-status error";
      localFolderStatus.textContent = error instanceof Error ? error.message : "De lokale map kon niet worden gelezen.";
    } finally {
      refreshLocalFiles.disabled = false;
      renderFiles();
    }
  }

  refreshLocalFiles.addEventListener("click", loadTabletFiles);
  renderFiles();
  loadUploadedFiles(sectionKey).then((stored) => {
    uploadedFiles = stored;
    renderFiles();
  });
  window.addEventListener("pageshow", loadTabletFiles);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) loadTabletFiles(); });
  setInterval(() => { if (!document.hidden) loadTabletFiles(); }, 30000);
}
