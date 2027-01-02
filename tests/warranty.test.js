import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { extractWarrantyDates, getWarrantyAlerts, getWarrantyRecords, saveWarrantyRecord, saveWarrantyRecords } from "../warranty.js";

function localDateOffset(date, offset) {
  const result = new Date(date);
  result.setDate(result.getDate() + offset);
  const year = result.getFullYear();
  const month = String(result.getMonth() + 1).padStart(2, "0");
  const day = String(result.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

beforeEach(() => {
  const data = new Map();
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value))
  };
});

test("extracts labelled numeric and Dutch month dates from PDF text", () => {
  assert.deepEqual(extractWarrantyDates(
    "Ingangsdatum garantie: 01-01-2024. De afloopdatum is 31 december 2026."
  ), {
    startDate: "2024-01-01",
    endDate: "2026-12-31"
  });
});

test("does not suggest unlabelled or invalid dates", () => {
  assert.deepEqual(extractWarrantyDates("01-01-2024 en 31-02-2026"), {
    startDate: "",
    endDate: ""
  });
});

test("stores per-asset warranty dates and alerts within 30 days", () => {
  const today = new Date(2026, 0, 1, 12);
  const base = {
    assetId: "BR-001",
    documentName: "garantie.pdf",
    startDate: "2025-01-01"
  };
  saveWarrantyRecord({ ...base, endDate: localDateOffset(today, 30) });
  saveWarrantyRecord({ ...base, documentName: "later.pdf", endDate: localDateOffset(today, 31) });

  const alerts = getWarrantyAlerts(today);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].documentName, "garantie.pdf");
  assert.equal(alerts[0].daysUntilExpiry, 30);
  assert.equal(getWarrantyRecords().length, 2);
});

test("rejects a warranty whose end date is before its start date", () => {
  assert.throws(() => saveWarrantyRecord({
    assetId: "BR-001",
    documentName: "invalid.pdf",
    startDate: "2026-02-01",
    endDate: "2026-01-31"
  }), /verloopdatum moet na de ingangsdatum/);
});

test("applies one date range to multiple selected documents in one update", () => {
  const sharedDates = {
    startDate: "2026-01-01",
    endDate: "2031-01-01"
  };
  const records = saveWarrantyRecords([
    { assetId: "BR-001", documentName: "dek.pdf", fileSize: 100, ...sharedDates },
    { assetId: "BR-001", documentName: "leuningen.pdf", fileSize: 200, ...sharedDates },
    { assetId: "BR-002", documentName: "fundering.pdf", fileSize: 300, ...sharedDates }
  ]);

  assert.equal(records.length, 3);
  assert.deepEqual(records.map((record) => [record.assetId, record.documentName, record.startDate, record.endDate]), [
    ["BR-001", "dek.pdf", "2026-01-01", "2031-01-01"],
    ["BR-001", "leuningen.pdf", "2026-01-01", "2031-01-01"],
    ["BR-002", "fundering.pdf", "2026-01-01", "2031-01-01"]
  ]);
});

test("does not partially save a bulk update containing invalid dates", () => {
  assert.throws(() => saveWarrantyRecords([
    { assetId: "BR-001", documentName: "valid.pdf", startDate: "2026-01-01", endDate: "2027-01-01" },
    { assetId: "BR-001", documentName: "invalid.pdf", startDate: "2027-01-01", endDate: "2026-01-01" }
  ]), /verloopdatum moet na de ingangsdatum/);
  assert.deepEqual(getWarrantyRecords(), []);
});
