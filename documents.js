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
  afgegevenvergunningen: {
    title: "Afgegeven Vergunningen",
    description: "Historische vergunningen en bijbehorende foto's."
  }
};

const params = new URLSearchParams(location.search);
const sectionKey = params.get("section");
const section = sections[sectionKey];
const assetId = params.get("id") || window.ASSETS[0].id;
const asset = window.ASSETS.find((item) => item.id === assetId);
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
  document.querySelectorAll('.nav-link[href^="sensors.html"]').forEach((link) => {
    link.href = `sensors.html?id=${encodeURIComponent(asset.id)}`;
  });
  document.querySelectorAll('.workspace-nav a[href^="sensors.html"]').forEach((link) => {
    link.href = `sensors.html?id=${encodeURIComponent(asset.id)}`;
  });

  const input = document.querySelector("#document-files");
  const list = document.querySelector("#document-list");
  const preview = document.querySelector("#pdf-preview");
  const previewTitle = document.querySelector("#pdf-preview-title");
  const openLink = document.querySelector("#pdf-open-link");
  const emptyPreview = document.querySelector("#pdf-empty");
  const uploadLabel = input.parentElement;
  const localFolderStatus = document.querySelector("#local-folder-status");
  const refreshLocalFiles = document.querySelector("#refresh-local-files");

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

  async function renderSpreadsheet(entry, sequence) {
    const materials = await import("./materials.js");
    const response = await fetch(entry.url);
    if (!response.ok) throw new Error(`Excel-bestand ophalen mislukt (${response.status}).`);
    const data = await response.arrayBuffer();
    if (sequence !== previewSequence) return;
    materials.renderMaterialsTable(preview, materials.mapXlsxToColumns(data));
  }

  function showDocument(entry) {
    const extension = entry.name.split(".").at(-1).toLowerCase();
    const isPdf = extension === "pdf";
    const isImage = ["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(extension);
    const isSpreadsheet = entry.name.toLowerCase().endsWith(".xlsx");
    const sequence = ++previewSequence;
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
      emptyPreview.querySelector("small").textContent = "Download het bestand om het op je tablet te openen.";
      openLink.download = entry.name;
      openLink.target = "_self";
      openLink.textContent = "Download bestand ↓";
    }
    openLink.hidden = false;
  }

  function renderIfcMaterials() {
    const panel = document.querySelector("#ifc-materials-panel");
    if (sectionKey !== "hoeveelhedenstaten" || !panel) return;
    let data = null;
    try { data = JSON.parse(localStorage.getItem("ifc-materials-paspoort") || "null"); } catch { data = null; }
    if (!data || !data.rows?.length) { panel.hidden = true; return; }
    document.querySelector("#ifc-materials-meta").textContent = `Geëxtraheerd uit ${data.file} · ${new Date(data.when).toLocaleString("nl-NL")}`;
    document.querySelector("#ifc-materials-count").textContent = `${data.rows.length} regels`;
    import("./materials.js").then(({ MATERIAL_COLUMNS, renderMaterialsTable }) => {
      renderMaterialsTable(document.querySelector("#ifc-materials-table"), { rows: data.rows, columns: MATERIAL_COLUMNS });
    });
    document.querySelector("#ifc-materials-export").onclick = async () => {
      const XLSX = await import("xlsx");
      const ws = XLSX.utils.json_to_sheet(data.rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Materialen paspoort");
      XLSX.writeFile(wb, `materiaal-paspoort-${data.file.replace(/\.[^.]+$/, "")}.xlsx`);
    };
    panel.hidden = false;
  }

  function renderFiles() {
    list.replaceChildren();
    const allFiles = [...tabletFiles, ...uploadedFiles];
    document.querySelector("#document-count").textContent = allFiles.length;
    if (allFiles.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-documents";
      empty.innerHTML = spreadsheetOnly
        ? "<span aria-hidden=\"true\">▧</span><strong>Nog geen Excel-bestanden</strong><small>Voeg een .xlsx-bestand toe of koppel de tabletmap.</small>"
        : "<span aria-hidden=\"true\">▧</span><strong>Nog geen documenten</strong><small>Voeg een bestand toe of koppel de tabletmap.</small>";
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
      list.append(button);
    }
    showDocument(allFiles.at(-1));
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
  });

  async function loadTabletFiles() {
    refreshLocalFiles.disabled = true;
    localFolderStatus.className = "local-folder-status";
    localFolderStatus.textContent = "Bestanden uit de tabletmap ophalen...";
    try {
      const response = await fetch(`/api/local-documents?section=${encodeURIComponent(sectionKey)}`, {
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Laden mislukt (${response.status}).`);
      tabletFiles = result.files.map((file) => ({ ...file, source: "tablet" }));
      localFolderStatus.className = "local-folder-status success";
      localFolderStatus.textContent = tabletFiles.length
        ? `${tabletFiles.length} bestand${tabletFiles.length === 1 ? "" : "en"} gekoppeld vanuit de tabletmap.`
        : "Map gevonden, maar nog geen geschikte bestanden in deze categorie.";
    } catch (error) {
      tabletFiles = [];
      localFolderStatus.className = "local-folder-status error";
      localFolderStatus.textContent = error instanceof Error
        ? `${error.message} Gezocht in /storage/emulated/0/Documents/Brug content.`
        : "De tabletmap kon niet worden gelezen.";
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
  renderIfcMaterials();
}
