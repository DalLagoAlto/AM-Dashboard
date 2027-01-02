# Amsterdam Assetmanagement Dashboard

Version 2 is a responsive, multi-page dashboard for civil engineering assets in Amsterdam.

## Run locally

Requires Node.js 20.19+.

```bash
termux-setup-storage
npm install
npm run dev
```

In Termux on Android, run `termux-setup-storage` once and grant storage permission. Start the dashboard with `npm run dev` and open the local URL printed by Vite, usually `http://localhost:5173`. The development server binds to localhost only so tablet files are not shared over Wi-Fi. Run `npm run build` to create the static site in `dist/`.

## Pages

- `index.html` — citywide overview, status metrics and searchable asset register.
- `gis.html` — interactive Amsterdam GIS map with status/type filters and links to assets.
- `asset.html?id=BR-001` — asset details and local IFC 3D model viewer (xeokit-sdk / WebIFC, WebGL).
- `specifications.html?id=BR-001` — asset-specific PDF preview. PDFs selected here stay in the current browser session.
- `documents.html?section=bestekken&id=BR-001` — asset-linked PDF pages for bestekken, guarantees, notifications, quantity statements, material research and inspection reports.
- `documents.html?section=afgegevenvergunningen&id=BR-001` — historical permits as PDFs and images.
- Guarantee PDFs can be selected under **Garantiebepalingen** to suggest start and end dates from searchable PDF text. Review or enter both dates manually, or select multiple PDFs and save the same date range for all of them; the overview shows expired guarantees and those expiring within 30 days.
- `sensors.html?id=BR-001` — eight sensor placeholders and the locally stored, approved deck-expansion alarm threshold.
- `vergunningen-check.html` — STRUCK platform link (set `VITE_STRUCK_PLATFORM_URL` in an untracked `.env.local`, zie `.env.example`; only HTTPS links are accepted).

The map uses Leaflet and OpenStreetMap tiles. The IFC viewer uses ifcOpenShell, rendered with WebGL, so it works in any browser with WebGL support (no WebGPU required), including Firefox and most Android Chrome builds. ifcOpenShell is open source under AGPL-3.0.

On a Termux development server, document pages read files directly from `/storage/emulated/0/Documents/Brug content`. Create one subfolder per category (for example `Bestekken`, `Inspectierapporten`, `Hoeveelhedenstaten`, `Materiaal onderzoek`, `Garantie bepalingen`, `Meldingen`, and `Afgegeven Vergunningen`); files inside each category folder are listed automatically, including files in nested subfolders up to three levels deep (shown with their relative path). The dashboard refreshes that category when opened or when **Ververs tabletmap** is pressed. Quantity statement folders, now labelled **Materialen paspoort**, expose `.xlsx` files only. The issued-permit category accepts PDFs and common image formats. The local-file API is available only to requests originating on the tablet itself; it is not included in the static production build or GitHub Pages deployment.

The overview report search extracts PDF text and uses Dutch OCR for pages without a usable text layer. OCR runs in the browser; the OCR engine and Dutch language data are downloaded from a CDN on first use and cached by the browser. PDF files are not uploaded. When **AI-antwoord via Mistral API** is enabled, extracted document text is sent to the configured Mistral API as described above.

On Windows windows powershell can be used.

Sensor fields are empty until a sensor source is connected. The overview alarm will blink only when a finite deck-expansion reading is supplied and an approved threshold has been set; no demo measurement or threshold is invented. The threshold is stored locally in the browser.

## Data and limitations

`assets.js` contains illustrative sample records and approximate coordinates only. These are not official municipal inspection data and must not be used for maintenance or safety decisions. Replace `window.ASSETS` with an approved Amsterdam data source before operational use. Records include `id`, `name`, `type`, `neighborhood`, `inspection`, `condition` (1-6 or unknown), `status` (`good`, `attention`, `critical`, or `unknown`), map coordinates, and `note`. Berlagebrug (brug 0423) is listed with unknown condition and inspection status until verified data is added. So is NEN2767-4 is in place these conditions are to be renamed to 1, 2, 3, 4, 5 and 6

No sample IFC model or asset PDF is supplied. Uploading files to the viewer opens them locally in the browser; it does not persist or upload them to a server.

Guarantee dates and their dashboard warnings are stored in the current browser only. The dashboard must be opened to see warnings; it does not send email or background push notifications. Scanned PDFs without selectable text need the dates entered manually. Confirm extracted dates against the original guarantee before relying on them.

## Large IFC models (200MB+) — shrink with 3D Tiles

Big IFC files load slowly in the viewer. Convert them once to a compact 3D Tiles tileset:

1. Install **Miniconda** (conda) from https://docs.conda.io/en/latest/miniconda.html
2. Create an environment with IfcOpenShell (do NOT install into `base` if you lack write rights there):

```bash
conda create -n ifc python=3.11 -y
conda activate ifc
conda install -c conda-forge ifcopenshell -y
IfcConvert --version   # verify
```

3. Use the desktop button `tools/verklein-ifc.bat` (double-click, pick the .ifc). It runs:
   - `IfcConvert model.ifc model.glb --use-world-coords`
   - glb → 3D Tiles tileset (`tileset.json`) in `tools/out/`

The viewer then streams only the visible tiles instead of parsing the full IFC.
