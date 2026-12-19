const SEARCH_SECTIONS = [
  "inspectierapporten",
  "meldingen",
  "bestekken",
  "garantiebepalingen",
  "hoeveelhedenstaten",
  "materiaalonderzoek",
  "afgegevenvergunningen"
];
const STOPWORDS = new Set(["de", "het", "een", "en", "van", "in", "op", "bij", "met", "zijn", "is", "aan", "te", "dat", "die", "dit", "voor", "niet", "wel", "er", "om", "als", "ook", "naar", "uit", "per", "door", "over"]);
const MAX_TEXT_LENGTH = 4000;

const assets = window.ASSETS || [];
const documents = [];
const textCache = new Map();

const form = document.querySelector("#search-form");
const input = document.querySelector("#search-input");
const aiToggle = document.querySelector("#search-ai");
const status = document.querySelector("#search-status");
const results = document.querySelector("#search-results");
const docCount = document.querySelector("#search-doc-count");

function tokenize(text) {
  return String(text).toLowerCase().split(/[^a-zà-ÿ0-9]+/i).filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

function findAsset(fileName, text) {
  const haystacks = [fileName.toLowerCase(), String(text || "").slice(0, 4000).toLowerCase()];
  for (const haystack of haystacks) {
    const match = assets.find((asset) => haystack.includes(asset.id.toLowerCase()) || haystack.includes(asset.name.toLowerCase()));
    if (match) return match;
  }
  return null;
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
  for (let page = 1; page <= maxPages; page++) {
    const page = await pdf.getPage(page);
    const content = await page.getTextContent();
    parts.push(content.items.map((item) => item.str).join(" "));
    page.cleanup();
  }
  let text = parts.join("\n").slice(0, MAX_TEXT_LENGTH * 4);
  const alnum = (text.match(/[a-z0-9]/gi) || []).length;
  if (alnum < 200) {
    // Waarschijnlijk gescande PDF zonder (goede) tekstlaag: OCR als fallback (langzaam, max 5 pagina's)
    const ocrText = await ocrPdf(pdf, Math.min(pdf.numPages, 5));
    text = `${text}\n${ocrText}`.slice(0, MAX_TEXT_LENGTH * 4);
  }
  textCache.set(url, text);
  return text;
}

async function ocrPdf(pdf, maxPages) {
  try {
    const [{ createWorker }, workerPath, corePath] = await Promise.all([
      import("tesseract.js"),
      import("tesseract.js/dist/worker.min.js?url"),
      import("tesseract.js-core/tesseract-core-lstm.wasm?url")
    ]);
    // Alle OCR-assets worden lokaal geserveerd (public/tessdata + gebundelde worker/core),
    // zodat het ook offline op de tablet werkt.
    const worker = await createWorker(["nld", "eng"], {
      workerPath: workerPath.default,
      corePath: corePath.default,
      langPath: `${window.location.origin}/tessdata/`,
      gzip: true,
      cacheMethod: "none"
    });
    const parts = [];
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvasContext: canvas.getContext("2d"), canvas, viewport }).promise;
      const { data } = await worker.recognize(canvas);
      parts.push(data.text);
      page.cleanup();
    }
    await worker.terminate();
    return parts.join("\n");
  } catch (error) {
    (window.__searchErrors = window.__searchErrors || []).push(`OCR: ${error instanceof Error ? error.message : String(error)}`);
    return "";
  }
}

async function loadDocuments() {
  status.textContent = "Rapporten laden uit de tabletmap...";
  const perSection = [];
  for (const section of SEARCH_SECTIONS) {
    try {
      const response = await fetch(`/api/local-documents?section=${section}`, { cache: "no-store" });
      if (!response.ok) {
        perSection.push(`${section}: HTTP ${response.status}`);
        continue;
      }
      const result = await response.json();
      if (result.files?.length) perSection.push(`${section}: ${result.files.length}`);
      for (const file of result.files || []) {
        documents.push({ ...file, section });
      }
    } catch { perSection.push(`${section}: fout`); }
  }
  docCount.textContent = String(documents.length);
  status.textContent = documents.length
    ? `${documents.length} documenten geladen (${perSection.join(", ")}).`
    : `Geen documenten gevonden. Per sectie: ${perSection.join(", ") || "leeg"}.`;
}

async function getDocumentText(doc) {
  const lower = doc.name.toLowerCase();
  try {
    if (lower.endsWith(".pdf")) return await extractPdfText(doc.url);
    if (lower.endsWith(".xlsx")) {
      const XLSX = await import("xlsx");
      const response = await fetch(doc.url);
      if (!response.ok) return null;
      const workbook = XLSX.read(await response.arrayBuffer(), { type: "array" });
      const parts = [];
      for (const sheetName of workbook.SheetNames) {
        parts.push(XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName]));
      }
      const text = parts.join("\n").slice(0, MAX_TEXT_LENGTH * 4);
      textCache.set(doc.url, text);
      return text;
    }
    return null;
  } catch (error) {
    (window.__searchErrors = window.__searchErrors || []).push(`${doc.name}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function localSearch(query) {
  const terms = tokenize(query);
  if (!terms.length) return [];
  const matches = [];
  for (const doc of documents) {
    const text = textCache.get(doc.url) || "";
    const haystack = `${doc.name}\n${text}`.toLowerCase();
    let score = 0;
    let firstIndex = -1;
    for (const term of terms) {
      const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\w*`, "gi");
      const found = haystack.match(regex);
      if (found) {
        score += found.length;
        const index = haystack.search(regex);
        if (firstIndex === -1 || index < firstIndex) firstIndex = index;
      }
    }
    if (score > 0) {
      const start = Math.max(0, firstIndex - 120);
      const snippet = (doc.name + " — " + text).slice(start, start + 320).replace(/\s+/g, " ").trim();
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
      <div class="search-result-head"><strong>${assetLabel}</strong><span>${escapeHtml(match.doc.section === "meldingen" ? "Melding" : match.doc.section)}</span></div>
      <a class="search-result-file" href="${escapeHtml(match.doc.url)}">${escapeHtml(match.doc.name)} ↗</a>
      <p>${highlight(match.snippet, match.terms)}…</p>`;
    results.append(item);
  }
}

async function aiSearch(query) {
  const docsWithText = [];
  for (const doc of documents) {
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
  const answerText = typeof result.answer === "string" ? result.answer : JSON.stringify(result.answer);
  answer.innerHTML = `<p>${escapeHtml(answerText).replace(/\n/g, "<br>")}</p>`;
  results.append(answer);
  if (result.sources?.length) {
    const sources = document.createElement("div");
    sources.className = "search-result";
    const links = result.sources.map((name) => {
      const doc = documents.find((d) => d.name === name);
      const label = doc ? `${name} (${doc.section})` : name;
      return doc ? `<a href="${escapeHtml(doc.url)}">${escapeHtml(label)} ↗</a>` : escapeHtml(label);
    });
    sources.innerHTML = `<div class="search-result-head"><strong>Bronnen</strong></div><p>${links.join(" · ")}</p>`;
    results.append(sources);
  }
}

const loadPromise = loadDocuments().catch(() => {
  status.textContent = "Rapporten konden niet worden geladen.";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = input.value.trim();
  if (!query) return;
  await loadPromise;
  if (aiToggle.checked) {
    status.textContent = "AI analyseert de rapporten...";
    results.replaceChildren();
    try {
      renderAiResult(await aiSearch(query), query);
    } catch (error) {
      status.textContent = `${error instanceof Error ? error.message : "AI-zoekopdracht mislukt."} Lokale zoekopdracht als fallback:`;
      await Promise.all(documents.map(async (doc) => { await getDocumentText(doc); }));
      renderLocalResults(localSearch(query), query);
    }
    return;
  }
  status.textContent = "Documenten doorzoeken...";
  await Promise.all(documents.map(async (doc) => { await getDocumentText(doc); }));
  const withText = documents.filter((doc) => (textCache.get(doc.url) || "").trim().length > 0).length;
  renderLocalResults(localSearch(query), query);
  const errors = window.__searchErrors || [];
  status.textContent += ` (${withText}/${documents.length} documenten met tekst${errors.length ? `; eerste fout: ${errors[0]}` : ""})`;
});

async function preloadTexts() {
  await Promise.all(documents.map(async (doc) => { await getDocumentText(doc); }));
}
