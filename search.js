const SEARCH_SECTIONS = [
  "specificatie",
  "inspectierapporten",
  "meldingen",
  "bestekken",
  "garantiebepalingen",
  "materiaalonderzoek",
  "satbestanden",
  "afgegevenvergunningen"
];
const SECTION_TITLES = {
  specificatie: "Specificaties",
  inspectierapporten: "Inspectierapporten",
  meldingen: "Meldingen",
  bestekken: "Bestekken",
  garantiebepalingen: "Garantiebepalingen",
  materiaalonderzoek: "Materiaalonderzoek",
  satbestanden: "SAT-protocollen",
  afgegevenvergunningen: "Afgegeven Vergunningen"
};
const SECTION_ALIASES = {
  specificatie: ["specificaties", "specs"],
  satbestanden: ["sat-protocollen", "sat protocollen", "sat-bestanden", "sat bestanden", "sat"],
  afgegevenvergunningen: ["vergunningen", "afgegeven vergunningen"]
};
const STOPWORDS = new Set(["de", "het", "een", "en", "van", "in", "op", "bij", "met", "zijn", "is", "aan", "te", "dat", "die", "dit", "voor", "niet", "wel", "er", "om", "als", "ook", "naar", "uit", "per", "door", "over"]);
const MAX_TEXT_LENGTH = 4000;
const MIN_PDF_TEXT_LENGTH = 200;

const assets = window.ASSETS || [];
const documents = [];
const textCache = new Map();
const pdfPagesCache = new Map();
let ocrWorker;
let ocrCurrentPage = "";

const form = document.querySelector("#search-form");
const input = document.querySelector("#search-input");
const aiToggle = document.querySelector("#search-ai");
const status = document.querySelector("#search-status");
const results = document.querySelector("#search-results");
const docCount = document.querySelector("#search-doc-count");
const searchButton = form.querySelector('button[type="submit"]');
searchButton.disabled = true;

function tokenize(text) {
  return String(text).toLowerCase().split(/[^a-zà-ÿ0-9]+/i).filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

function normalize(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findAsset(fileName, text) {
  const haystacks = [fileName, String(text || "").slice(0, 4000)];
  const normalized = haystacks.map(normalize);
  for (const haystack of haystacks) {
    const lower = haystack.toLowerCase();
    const match = assets.find((asset) => lower.includes(asset.id.toLowerCase()) || lower.includes(asset.name.toLowerCase()));
    if (match) return match;
  }
  const term = normalize(fileName);
  return assets.find((asset) => normalized.some((h) => h.includes(normalize(asset.id))) && normalize(asset.id).includes(term))
      || assets.find((asset) => normalize(asset.id) === term || normalize(asset.id).endsWith(term))
      || null;
}

async function extractPdfText(url) {
  if (textCache.has(url)) return textCache.get(url);
  const [{ getDocument, GlobalWorkerOptions }, workerModule] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ]);
  GlobalWorkerOptions.workerSrc = workerModule.default;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const pdf = await getDocument({ data: new Uint8Array(await response.arrayBuffer()) }).promise;
  const maxPages = Math.min(pdf.numPages, 25);
  const parts = [];
  const needsOcr = [];
  const ocrDone = [];
  try {
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items.map((item) => item.str).join(" ");
      parts.push(pageText);
      needsOcr.push(pageText.replace(/\s/g, "").length < MIN_PDF_TEXT_LENGTH);
      ocrDone.push(false);
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }
  const text = parts.join("\n").slice(0, MAX_TEXT_LENGTH * 4);
  pdfPagesCache.set(url, { pages: parts, needsOcr, ocrDone });
  textCache.set(url, text);
  return text;
}

async function getOcrWorker() {
  if (!ocrWorker) {
    const { createWorker } = await import("tesseract.js");
    ocrWorker = await createWorker("nld", 1, {
      logger: ({ status: workerStatus, progress }) => {
        const progressText = workerStatus === "recognizing text" && Number.isFinite(progress)
          ? ` (${Math.round(progress * 100)}%)`
          : "";
        status.textContent = `${ocrCurrentPage || "OCR voorbereiden"}: ${workerStatus}${progressText}`;
      }
    });
  }
  return ocrWorker;
}

async function extractScannedPdfText(doc, worker, onPageComplete, force = false) {
  const cached = pdfPagesCache.get(doc.url);
  if (!cached || !cached.pages.some((_, index) =>
    cached.needsOcr[index] || (force && !cached.ocrDone[index])
  )) return;

  const response = await fetch(doc.url);
  if (!response.ok) throw new Error(`${doc.name}: PDF ophalen mislukt (HTTP ${response.status}).`);
  const [{ getDocument, GlobalWorkerOptions }, workerModule] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ]);
  GlobalWorkerOptions.workerSrc = workerModule.default;
  const pdf = await getDocument({ data: new Uint8Array(await response.arrayBuffer()) }).promise;

  try {
    for (let index = 0; index < cached.needsOcr.length; index++) {
      if (!cached.needsOcr[index] && (!force || cached.ocrDone[index])) continue;
      const pageNumber = index + 1;
      ocrCurrentPage = `OCR ${doc.name} · pagina ${pageNumber}`;
      const page = await pdf.getPage(pageNumber);
      const canvas = document.createElement("canvas");
      try {
        const viewport = page.getViewport({ scale: 1.7 });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas-context niet beschikbaar.");
        await page.render({ canvasContext: context, canvas, viewport }).promise;
        const { data } = await worker.recognize(canvas);
        cached.pages[index] = [cached.pages[index], data.text].filter(Boolean).join(" ");
        cached.needsOcr[index] = false;
        cached.ocrDone[index] = true;
        onPageComplete();
      } finally {
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  } finally {
    ocrCurrentPage = "";
    await pdf.destroy();
  }

  const text = cached.pages.join("\n").slice(0, MAX_TEXT_LENGTH * 4);
  textCache.set(doc.url, text);
}

async function prepareOcr(docs, force = false) {
  const scannedPdfs = docs.filter((doc) => {
    if (!doc.name.toLowerCase().endsWith(".pdf")) return false;
    const cached = pdfPagesCache.get(doc.url);
    return cached?.pages.some((_, index) =>
      cached.needsOcr[index] || (force && !cached.ocrDone[index])
    );
  });
  const totalPages = scannedPdfs.reduce((total, doc) => {
    const cached = pdfPagesCache.get(doc.url);
    return total + cached.pages.filter((_, index) =>
      cached.needsOcr[index] || (force && !cached.ocrDone[index])
    ).length;
  }, 0);
  if (!totalPages) return;

  let completedPages = 0;
  status.textContent = `OCR wordt voorbereid voor ${totalPages} pagina's. Bij de eerste keer worden de OCR-engine en de Nederlandse taaldata gedownload...`;
  const worker = await getOcrWorker();
  for (const doc of scannedPdfs) {
    await extractScannedPdfText(doc, worker, () => {
      completedPages++;
      status.textContent = `OCR uitgevoerd op ${completedPages} van ${totalPages} pagina's.`;
    }, force);
  }
  ocrCurrentPage = "";
}

async function searchWithOcrFallback(query, docs) {
  await prepareOcr(docs);
  let matches = localSearch(query);
  if (matches.length) return matches;

  const needsFallbackOcr = docs.some((doc) => {
    if (!doc.name.toLowerCase().endsWith(".pdf")) return false;
    const cached = pdfPagesCache.get(doc.url);
    return cached?.ocrDone.some((done) => !done);
  });
  if (!needsFallbackOcr) return matches;

  status.textContent = "Geen teksttreffers. Extra OCR op de resterende PDF-pagina's...";
  await prepareOcr(docs, true);
  return localSearch(query);
}

async function loadDocuments() {
  status.textContent = "Rapporten laden uit de map...";
  for (const section of SEARCH_SECTIONS) {
    try {
      const response = await fetch(`/api/local-documents?section=${section}`, { cache: "no-store" });
      if (!response.ok) continue;
      const result = await response.json();
      for (const file of result.files) {
        documents.push({ ...file, section });
      }
    } catch { /* sectie niet beschikbaar */ }
  }
  docCount.textContent = String(documents.length);
  status.textContent = documents.length
    ? `${documents.length} documenten gevonden. Inhoud doorzoekbaar maken...`
    : "Geen rapporten gevonden in de geselecteerde mappen.";
}

async function getDocumentText(doc) {
  const lower = doc.name.toLowerCase();
  try {
    if (lower.endsWith(".pdf")) return await extractPdfText(doc.url);
    if (lower.endsWith(".xlsx")) {
      const ExcelJS = await import("exceljs");
      const response = await fetch(doc.url);
      if (!response.ok) return null;
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await response.arrayBuffer());
      const parts = [];
      workbook.eachSheet((sheet) => {
        sheet.eachRow({ includeEmpty: false }, (row) => {
          parts.push(row.values.slice(1).filter((v) => v != null).map((v) => String(v?.text ?? v?.result ?? v)).join(" "));
        });
      });
      const text = parts.join("\n").slice(0, MAX_TEXT_LENGTH * 4);
      textCache.set(doc.url, text);
      return text;
    }
    return null;
  } catch {
    return null;
  }
}

function localSearch(query) {
  const terms = tokenize(query);
  if (!terms.length) return [];
  const matches = [];
  for (const doc of documents) {
    const text = textCache.get(doc.url);
    if (!text) continue;
    const lower = text.toLowerCase();
    let score = 0;
    let firstIndex = -1;
    for (const term of terms) {
      const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\w*`, "gi");
      const found = lower.match(regex);
      if (found) {
        score += found.length;
        const index = lower.search(regex);
        if (firstIndex === -1 || index < firstIndex) firstIndex = index;
      }
    }
    if (score > 0) {
      const start = Math.max(0, firstIndex - 120);
      const snippet = text.slice(start, start + 320).replace(/\s+/g, " ").trim();
      matches.push({ doc, score, snippet, terms });
    }
  }
  return matches.sort((a, b) => b.score - a.score);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function highlight(snippet, terms) {
  let html = escapeHtml(snippet);
  for (const term of terms) {
    const regex = new RegExp(`\\b(${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\w*)`, "gi");
    html = html.replace(regex, "<mark>$1</mark>");
  }
  return html;
}

function renderLocalResults(matches, query) {
  results.replaceChildren();
  if (!matches.length) {
    status.textContent = `Geen rapporten gevonden voor "${query}".`;
    return;
  }
  status.textContent = `${matches.length} rapport${matches.length === 1 ? "" : "en"} met treffers voor "${query}":`;
  for (const match of matches) {
    const asset = findAsset(match.doc.name, textCache.get(match.doc.url) || match.doc.asset || "");
    const item = document.createElement("div");
    item.className = "search-result";
    const assetLabel = asset
      ? `<a href="asset.html?id=${encodeURIComponent(asset.id)}">${escapeHtml(asset.name)}</a>`
      : "Onbekende asset";
    item.innerHTML = `
      <div class="search-result-head"><strong>${assetLabel}</strong><span>${escapeHtml(SECTION_TITLES[match.doc.section] || "Rapport")}</span></div>
      <a class="search-result-file" href="${escapeHtml(match.doc.url)}" target="_blank" rel="noopener">${escapeHtml(match.doc.name)}</a>
      <p>${highlight(match.snippet, match.terms)}…</p>`;
    results.append(item);
  }
}

function detectSection(query) {
  const q = normalize(query);
  return SEARCH_SECTIONS.find((section) => [section, ...(SECTION_ALIASES[section] || [])]
    .some((alias) => q.includes(normalize(alias))));
}

async function aiSearch(query) {
  const section = detectSection(query);
  const docsWithText = [];
  for (const doc of documents) {
    if (section && doc.section !== section) continue;
    const text = await getDocumentText(doc);
    if (text) docsWithText.push({ name: doc.name, section: doc.section, text: text.slice(0, MAX_TEXT_LENGTH) });
  }
  const response = await fetch("/api/ai-search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, documents: docsWithText })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `AI-zoekopdracht mislukt (${response.status}).`);
  return result;
}

function renderAiResult(result, query) {
  results.replaceChildren();
  status.textContent = `AI-antwoord op "${query}":`;
  const answer = document.createElement("div");
  answer.className = "search-result search-ai-answer";
  answer.innerHTML = `<p>${escapeHtml(result.answer).replace(/\n/g, "<br>")}</p>`;
  results.append(answer);
  if (result.sources?.length) {
    const sources = document.createElement("div");
    sources.className = "search-result";
    sources.innerHTML = `<div class="search-result-head"><strong>Bronnen</strong></div><p>${result.sources.map(escapeHtml).join(", ")}</p>`;
    results.append(sources);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = input.value.trim();
  if (!query) return;
  searchButton.disabled = true;
  results.replaceChildren();
  try {
    if (aiToggle.checked) {
      try {
        const section = detectSection(query);
        await prepareOcr(documents.filter((doc) => !section || doc.section === section));
        status.textContent = "AI analyseert de rapporten...";
        renderAiResult(await aiSearch(query), query);
      } catch (error) {
        const message = error instanceof Error ? error.message : "AI-zoekopdracht mislukt.";
        renderLocalResults(localSearch(query), query);
        status.textContent = `${message} Lokale zoekopdracht als fallback: ${status.textContent}`;
      }
    } else {
      try {
        renderLocalResults(await searchWithOcrFallback(query, documents), query);
      } catch (error) {
        const message = error instanceof Error ? error.message : "OCR is mislukt.";
        renderLocalResults(localSearch(query), query);
        status.textContent = `OCR niet volledig uitgevoerd (${message}). Alleen beschikbare tekst is doorzocht. ${status.textContent}`;
      }
    }
  } finally {
    searchButton.disabled = false;
  }
});

async function preloadTexts() {
  await Promise.all(documents.map(async (doc) => { await getDocumentText(doc); }));
}

loadDocuments().then(async () => {
  await preloadTexts();
  searchButton.disabled = false;
  status.textContent = documents.length
    ? `${documents.length} documenten geladen. Typ een vraag of trefwoord.`
    : "Geen rapporten gevonden in de geselecteerde mappen.";
}).catch(() => {
  status.textContent = "Rapporten konden niet worden geladen.";
});
