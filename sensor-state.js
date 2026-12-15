const thresholdStorageKey = "am-dashboard.deck-expansion-threshold-mm";

export const sensorChannels = [
  { id: "deck-expansion", name: "Uitzetting brugdek", unit: "mm" },
  { id: "sensor-2", name: "Sensorveld 2", unit: null },
  { id: "sensor-3", name: "Sensorveld 3", unit: null },
  { id: "sensor-4", name: "Sensorveld 4", unit: null },
  { id: "sensor-5", name: "Sensorveld 5", unit: null },
  { id: "sensor-6", name: "Sensorveld 6", unit: null },
  { id: "sensor-7", name: "Sensorveld 7", unit: null },
  { id: "sensor-8", name: "Sensorveld 8", unit: null }
];

export function getDeckExpansionThreshold() {
  const storedValue = localStorage.getItem(thresholdStorageKey);
  if (storedValue === null || storedValue.trim() === "") return null;
  const threshold = Number(storedValue);
  return Number.isFinite(threshold) && threshold >= 0 ? threshold : null;
}

export function setDeckExpansionThreshold(value) {
  if (!Number.isFinite(value) || value < 0) {
    throw new TypeError("De alarmgrens moet een niet-negatief getal zijn.");
  }
  localStorage.setItem(thresholdStorageKey, String(value));
}

export function getDeckExpansionAlarm() {
  const reading = window.SENSOR_READINGS?.deckExpansionMm;
  const threshold = getDeckExpansionThreshold();
  if (!Number.isFinite(reading) || threshold === null) {
    return { state: "not-configured", reading: Number.isFinite(reading) ? reading : null, threshold };
  }
  return {
    state: reading > threshold ? "alarm" : "normal",
    reading,
    threshold
  };
}
