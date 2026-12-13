# Amsterdam Assetmanagement Dashboard

Version 2 is a responsive, multi-page dashboard for civil engineering assets in Amsterdam.

## Run locally

Requires Node.js 20.19+.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Run `npm run build` to create the static site in `dist/`.

## Pages

- `index.html` — citywide overview, status metrics and searchable asset register.
- `gis.html` — interactive Amsterdam GIS map with status/type filters and links to assets.
- `asset.html?id=BR-001` — asset details and local IFC / IFCZIP 3D model viewer.
- `specifications.html?id=BR-001` — asset-specific PDF preview. PDFs selected here stay in the current browser session.
- `documents.html?section=bestekken&id=BR-001` — asset-linked PDF pages for bestekken, guarantees, notifications, quantity statements, material research and inspection reports.

The map uses Leaflet and OpenStreetMap tiles. The IFC viewer uses the published `@ifc-lite` parser, geometry, renderer and WASM packages. It requires a recent browser with WebGPU (for example, Chrome or Edge). The upstream project is [LTplus-AG/ifc-lite](https://github.com/LTplus-AG/ifc-lite), licensed under MPL-2.0.

## Data and limitations

`assets.js` contains illustrative sample records and approximate coordinates only. These are not official municipal inspection data and must not be used for maintenance or safety decisions. Replace `window.ASSETS` with an approved Amsterdam data source before operational use. Records include `id`, `name`, `type`, `neighborhood`, `inspection`, `condition` (1-5), `status` (`good`, `attention`, or `critical`), map coordinates, and `note`.

No sample IFC model or asset PDF is supplied. Uploading files to the viewer opens them locally in the browser; it does not persist or upload them to a server.
