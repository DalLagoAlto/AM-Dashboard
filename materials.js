// Gedeelde materialenpaspoort-logica: xlsx renderen en materialen uit IFC halen.
// Kolomdefinitie is hier aan te passen: voeg aliases toe aan de kolommen.
import ExcelJS from "exceljs";

export const MATERIAL_COLUMNS = [
  { key: "onderdeel", label: "Onderdeel", aliases: ["onderdeel", "element", "naam", "name", "object", "objectnaam", "description", "beschrijving"] },
  { key: "code", label: "Code (NL-SfB / IMBOR)", aliases: ["nl-sfb", "nl-sfbcode", "nlbe-sfb", "nlbesfb", "nlbesfbcode", "sfb", "sfb-code", "sfbcode", "imbort", "imbortcode", "imbort-code", "imbor", "code", "codering", "classificatie", "elementcode"] },
  { key: "materiaal", label: "Materiaal", aliases: ["materiaal", "material", "materiaalnaam", "materiaalcode"] },
  { key: "hoeveelheid", label: "Hoeveelheid", aliases: ["hoeveelheid", "quantity", "waarde", "hoeveelheidwaarde"] },
  { key: "eenheid", label: "Eenheid", aliases: ["eenheid", "unit", "eh", "eenheidcode", "ae"] }
];

function normalizeHeader(header) {
  return String(header || "").toLowerCase().trim().replace(/[^a-z0-9-]/g, "");
}

export async function mapXlsxToColumns(arrayBuffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(arrayBuffer);
  const sheet = workbook.worksheets[0];
  const aoa = [];
  sheet.eachRow({ includeEmpty: true }, (row) => {
    aoa.push(row.values.slice(1));
  });
  if (!aoa.length) return { rows: [], columns: [] };
  const headerRow = aoa[0].map(normalizeHeader);
  const columns = headerRow.map((header, index) => {
    const match = MATERIAL_COLUMNS.find((column) => column.aliases.includes(header));
    return { index, key: match ? match.key : `col-${index}`, label: match ? match.label : String(aoa[0][index] ?? `Kolom ${index + 1}`), sourceHeader: String(aoa[0][index] ?? "") };
  });
  const rows = aoa.slice(1)
    .filter((cells) => cells.some((cell) => String(cell).trim() !== ""))
    .map((cells) => {
      const row = {};
      for (const column of columns) row[column.key] = cells[column.index] ?? "";
      return row;
    });
  const ordered = [
    ...MATERIAL_COLUMNS.map((column) => columns.find((c) => c.key === column.key)).filter(Boolean),
    ...columns.filter((c) => !MATERIAL_COLUMNS.some((m) => m.key === c.key))
  ];
  return { rows, columns: ordered };
}

export function renderMaterialsTable(container, { rows, columns }) {
  container.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "materials-empty";
    empty.textContent = "Geen materialen gevonden.";
    container.append(empty);
    return;
  }
  const table = document.createElement("table");
  table.className = "materials-table";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const column of columns) {
    const th = document.createElement("th");
    th.textContent = column.label;
    headRow.append(th);
  }
  head.append(headRow);
  table.append(head);
  const body = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const column of columns) {
      const td = document.createElement("td");
      td.textContent = row[column.key] ?? "";
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(body);
  container.append(table);
}

export function extractIfcMaterials(ifcAPI, modelID, WebIFC) {
  const materialIDs = ifcAPI.GetLineIDsWithType(modelID, WebIFC.IFCMATERIAL, true);
  const materials = new Map();
  for (const id of materialIDs) {
    const line = ifcAPI.GetLine(modelID, id, true);
    if (line?.Name?.value) materials.set(id, line.Name.value);
  }

  const elementMaterials = new Map();
  const associateIDs = ifcAPI.GetLineIDsWithType(modelID, WebIFC.IFC_REL_ASSOCIATES_MATERIAL, true);
  for (const id of associateIDs) {
    const rel = ifcAPI.GetLine(modelID, id, true);
    const related = rel?.RelatedObjects?.value ?? [];
    const materialNames = (rel?.RelatingMaterial?.value ? [rel.RelatingMaterial.value] : [])
      .map((materialID) => materials.get(materialID))
      .filter(Boolean);
    for (const objectID of related) {
      if (!elementMaterials.has(objectID)) elementMaterials.set(objectID, []);
      elementMaterials.get(objectID).push(...materialNames);
    }
  }

  const codes = new Map();
  const psetRelIDs = ifcAPI.GetLineIDsWithType(modelID, WebIFC.IFC_REL_DEFINES_BY_PROPERTIES, true);
  for (const id of psetRelIDs) {
    const rel = ifcAPI.GetLine(modelID, id, true);
    const psetID = rel?.RelatingPropertyDefinition?.value;
    const pset = psetID ? ifcAPI.GetLine(modelID, psetID, true) : null;
    const properties = pset?.HasProperties?.value ?? [];
    for (const propertyID of properties) {
      const property = ifcAPI.GetLine(modelID, propertyID, true);
      const name = property?.Name?.value ?? "";
      if (/sfb|imbor/i.test(name) && property?.NominalValue?.value?.value != null) {
        for (const objectID of rel?.RelatedObjects?.value ?? []) {
          if (!codes.has(objectID)) codes.set(objectID, []);
          codes.get(objectID).push(String(property.NominalValue.value.value));
        }
      }
    }
  }

  const quantityIDs = ifcAPI.GetLineIDsWithType(modelID, WebIFC.IFCELEMENTQUANTITY, true);
  const rows = [];
  for (const id of quantityIDs) {
    const quantity = ifcAPI.GetLine(modelID, id, true);
    const related = ifcAPI.GetLine(modelID, id, true, true);
    const objectIDs = (related?.Objects?.value ?? related?.RelatedObjects?.value ?? []);
    const quantities = (quantity?.Quantities?.value ?? []).map((quantityID) => ifcAPI.GetLine(modelID, quantityID, true));
    for (const objectID of objectIDs.length ? objectIDs : [null]) {
      const element = objectID ? ifcAPI.GetLine(modelID, objectID, true) : null;
      for (const q of quantities) {
        const value = q?.LengthValue?.value ?? q?.AreaValue?.value ?? q?.VolumeValue?.value ?? q?.CountValue?.value ?? q?.WeightValue?.value;
        if (value == null) continue;
        rows.push({
          onderdeel: element?.Name?.value || (objectID ? `Element ${objectID}` : quantity?.Name?.value || ""),
          code: (codes.get(objectID) ?? []).join(", "),
          materiaal: (elementMaterials.get(objectID) ?? []).join(", "),
          hoeveelheid: value,
          eenheid: q?.Unit?.value?.Symbol?.value ?? q?.Name?.value ?? ""
        });
      }
    }
  }
  if (!rows.length) {
    for (const [objectID, materialNames] of elementMaterials) {
      rows.push({
        onderdeel: `Element ${objectID}`,
        code: (codes.get(objectID) ?? []).join(", "),
        materiaal: materialNames.join(", "),
        hoeveelheid: "",
        eenheid: ""
      });
    }
  }
  const columns = MATERIAL_COLUMNS.map((column) => ({ key: column.key, label: column.label }));
  return { rows, columns };
}
