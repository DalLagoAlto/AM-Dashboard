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
  for (let page = 1; page <= maxPages; page++) {
    const page = await pdf.getPage(page);
    const content = await page.getTextContent();
    parts.push(content.items.map((item) => item.str).join(" "));
    page.cleanup();
  }
  const text = parts.join("\n").slice(0, MAX_TEXT_LENGTH * 4);
  textCache.set(url, text);
  return text;
}

async function loadDocuments() {
  status.textContent = "Rapporten laden uit de tabletmap...";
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
    ? `${documents.length} documenten gevonden. Typ een vraag of trefwoord.`
    : "Geen rapporten gevonden in de tabletmap (Inspectierapporten / Meldingen).";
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
      <div class="search-result-head"><strong>${assetLabel}</strong><span>${escapeHtml(match.doc.section === "meldingen" ? "Melding" : "Inspectierapport")}</span></div>
      <a class="search-result-file" href="documents.html?section=${match.doc.section}&id=${asset ? encodeURIComponent(asset.id) : ""}">${escapeHtml(match.doc.name)}</a>
      <p>${highlight(match.snippet, match.terms)}…</p>`;
    results.append(item);
  }
}

function detectSection(query) {
  const q = query.toLowerCase();
  return SEARCH_SECTIONS.find((section) => q.includes(section.replace(/\s/g, "")) || q.includes(section));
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
  if (aiToggle.checked) {
    status.textContent = "AI analyseert de rapporten...";
    results.replaceChildren();
    try {
      renderAiResult(await aiSearch(query), query);
    } catch (error) {
      status.textContent = `${error instanceof Error ? error.message : "AI-zoekopdracht mislukt."} Lokale zoekopdracht als fallback:`;
      renderLocalResults(localSearch(query), query);
    }
    return;
  }
  renderLocalResults(localSearch(query), query);
});

async function preloadTexts() {
  await Promise.all(documents.map(async (doc) => { await getDocumentText(doc); }));
}

loadDocuments().then(preloadTexts).catch(() => {
  status.textContent = "Rapporten konden niet worden geladen.";
});
