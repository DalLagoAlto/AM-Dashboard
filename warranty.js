const STORAGE_KEY = "am-dashboard-warranties";
const WARNING_DAYS = 30;
const MONTHS = {
  januari: "01",
  februari: "02",
  maart: "03",
  april: "04",
  mei: "05",
  juni: "06",
  juli: "07",
  augustus: "08",
  september: "09",
  oktober: "10",
  november: "11",
  december: "12"
};

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function readDateCandidates(text) {
  const candidates = [];
  const patterns = [
    { regex: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, format: ([, year, month, day]) => `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` },
    { regex: /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g, format: ([, day, month, year]) => `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` },
    { regex: /\b(\d{1,2})\s+(januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\s+(\d{4})\b/gi, format: ([, day, month, year]) => `${year}-${MONTHS[month.toLowerCase()]}-${day.padStart(2, "0")}` }
  ];

  for (const { regex, format } of patterns) {
    for (const match of text.matchAll(regex)) {
      const value = format(match);
      if (isValidDate(value)) candidates.push({ value, index: match.index });
    }
  }
  return candidates.sort((a, b) => a.index - b.index);
}

function nearestLabelledDate(text, candidates, labels) {
  const matches = [];
  for (const label of labels) {
    for (const match of text.matchAll(label)) {
      const nearby = candidates
        .map((candidate) => ({
          ...candidate,
          distance: Math.abs(candidate.index - match.index),
          followsLabel: candidate.index >= match.index
        }))
        .filter((candidate) => candidate.distance <= 100)
        .sort((a, b) => a.distance - b.distance || Number(b.followsLabel) - Number(a.followsLabel));
      if (nearby.length && (
        nearby.length === 1
        || nearby[0].distance < nearby[1].distance
        || (nearby[0].distance === nearby[1].distance && nearby[0].followsLabel && !nearby[1].followsLabel)
      )) {
        matches.push(nearby[0].value);
      }
    }
  }
  const unique = [...new Set(matches)];
  return unique.length === 1 ? unique[0] : "";
}

export function extractWarrantyDates(text) {
  const normalized = String(text || "").toLocaleLowerCase("nl");
  const candidates = readDateCandidates(normalized);
  return {
    startDate: nearestLabelledDate(normalized, candidates, [
      /\bingangsdatum\b/g,
      /\baanvangsdatum\b/g,
      /\bstartdatum\b/g,
      /\bgarantie\s+(?:start|ingang|aanvang)\b/g,
      /\bingegaan\s+op\b/g,
      /\bgeldig\s+vanaf\b/g,
      /\bvan\s+kracht\s+vanaf\b/g,
      /\bvanaf\b/g
    ]),
    endDate: nearestLabelledDate(normalized, candidates, [
      /\beinddatum\b/g,
      /\bafloopdatum\b/g,
      /\bvervaldatum\b/g,
      /\bgeldig\s+tot\b/g,
      /\btot\s+en\s+met\b/g,
      /\b(?:vervalt|eindigt|loopt)\s+(?:op|tot)\b/g,
      /\bgarantie\s+(?:loopt\s+)?tot\b/g
    ])
  };
}

export function getWarrantyRecords() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return [];
  const records = JSON.parse(stored);
  if (!Array.isArray(records)) throw new Error("De lokaal opgeslagen garantielijst is ongeldig.");
  return records;
}

export function saveWarrantyRecord(record) {
  return saveWarrantyRecords([record])[0];
}

export function saveWarrantyRecords(updates) {
  if (!Array.isArray(updates) || updates.length === 0) {
    throw new Error("Selecteer minimaal één garantiedocument.");
  }
  for (const record of updates) {
    const { assetId, documentName, startDate, endDate } = record;
    if (!assetId || !documentName || !isValidDate(startDate) || !isValidDate(endDate) || endDate < startDate) {
      throw new Error("Vul geldige ingangs- en verloopdatums in; de verloopdatum moet na de ingangsdatum liggen.");
    }
  }
  const records = getWarrantyRecords();
  for (const record of updates) {
    const { assetId, documentName, startDate, endDate, fileSize } = record;
    const updated = {
      assetId,
      documentName,
      startDate,
      endDate,
      fileSize,
      updatedAt: new Date().toISOString()
    };
    const existing = records.findIndex((item) => item.assetId === assetId && item.documentName === documentName);
    if (existing === -1) records.push(updated);
    else records[existing] = updated;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  return updates.map((record) => records.find((item) =>
    item.assetId === record.assetId && item.documentName === record.documentName
  ));
}

export function getWarrantyAlerts(now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return getWarrantyRecords()
    .map((record) => ({
      ...record,
      daysUntilExpiry: Math.ceil((Date.parse(`${record.endDate}T00:00:00.000Z`) - today) / 86400000)
    }))
    .filter((record) => record.daysUntilExpiry <= WARNING_DAYS)
    .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry);
}

export function getWarrantyWarningDays() {
  return WARNING_DAYS;
}
