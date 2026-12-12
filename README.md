# Amsterdam Assetmanagement Dashboard

A lightweight, responsive web dashboard for the status of civil engineering assets in Amsterdam, including bridges, quay walls and locks.

## Run locally

Open `index.html` in a browser. No build step, package installation or server is required. To serve it locally, run `python3 -m http.server 8000` from this directory and visit `http://localhost:8000`.

## Included

- Citywide status metrics, schematic map and priority list.
- Search and filters for asset type and status.
- CSV export of the currently filtered objects.
- Responsive layout for desktop and mobile.

## Data

`assets.js` contains illustrative sample records and approximate map positions only. They are not official municipal inspection data and must not be used to make maintenance or safety decisions. Replace `window.ASSETS` with an approved Amsterdam data source before operational use. The expected record fields are `id`, `name`, `type`, `neighborhood`, `inspection`, `condition` (1-5), `status` (`good`, `attention`, or `critical`), `x`, `y`, and `note`.
