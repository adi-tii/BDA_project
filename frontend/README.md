# RetailIQ frontend

React + Vite + Tailwind CSS 4 dashboard for the Hadoop MapReduce retail analytics project.
It only reads the existing FastAPI backend; no backend logic is duplicated here.

## Run it

```bash
# 1. Backend (from the project root)
source .venv/bin/activate
uvicorn backend.main:app --port 8000

# 2. Frontend (from frontend/)
npm install
npm run dev          # http://localhost:5173
npm run build        # production build in dist/
```

The API address is `VITE_API_BASE_URL` in `frontend/.env` (default `http://127.0.0.1:8000`).
Dark is the default theme; the toggle in the top bar remembers your choice.

## Pages

| Route | Page | Data |
|---|---|---|
| `/` | Overview: living pipeline, KPI bento | `/api/summary`, `/api/health`, `/api/monthly` |
| `/analytics` | Sales analytics bento | `/api/summary`, `/api/monthly`, `/api/countries`, `/api/products/*` |
| `/products` | Product explorer, instant search | `/api/products/revenue` + `/quantity` (loaded once, joined by product key) |
| `/geography` | Geographic insights | `/api/countries` |
| `/pipeline` | Hadoop pipeline run and logs | `/api/pipeline/status`, `POST /api/pipeline/run` |
| `/data` | Verification, data quality, charts, inspector | `/api/health`, `/api/data-quality`, `/api/graphs`, result endpoints |

## Needs the backend update

The data-quality panel reads `GET /api/data-quality`. Use the updated `backend/main.py`
(adds that read-only endpoint). With an older backend the panel explains what to update
instead of failing.

## Pipeline runs

Runs are disabled on the server by default. When you press Run and the API answers 403,
the page shows the exact command to enable it:

```bash
source .venv/bin/activate
RETAIL_ENABLE_PIPELINE=1 uvicorn backend.main:app --port 8000
```

Activate the virtual environment first: `run_pipeline.sh` calls `python3`. Hadoop mode also needs Hadoop running.

## What changed from the first version

Bugs fixed
- Search on Product explorer and Geographic insights crashed the page: `X` (clear-search icon) was used but never imported.
- Product search no longer calls the API per keystroke. All products load once and filter in the browser, with real global ranks.
- Pipeline "Pipeline execution is disabled" is now a designed locked state with the enable command, plus a confirm step before a real run.
- A shared data layer (TanStack Query) caches requests, cancels stale ones and removes duplicate fetches.
- Dead API calls (`/api/verification`, `/api/output-files`) removed.

Design fixes
- About 100 leftover green-palette text colours in the old CSS (no dark overrides) caused the dark-on-dark text. All colours now come from the theme tokens.
- Charts take colours from CSS variables, so grids, ticks, tooltips and cursors follow the theme.
- Minimum text size is 12 px; month labels read "Nov 2011" instead of "Nov 11".
- December 2011 (data ends 9 Dec) is drawn dashed / hatched instead of as a real −69.6 % collapse. This is the one dataset fact recorded in `src/lib/format.js` (`PARTIAL_MONTHS`).

## Structure

```
src/
  App.jsx               shell: sidebar, top bar, routes, error boundary
  styles.css            theme tokens + Tailwind mapping + motion
  lib/                  api, queries (TanStack Query), format, theme, utils
  components/ui/        button, badge, card, item, select, separator, skeleton, chart
  components/           common, dialogs, PipelineFlow, PriceVolumeScatter
  pages/                Overview, Analytics, Products, Geography, Pipeline, DataVerification
```

Charts are Recharts 2.15 (keep this major version: the chart wrapper targets v2).
The price-against-volume scatter is a canvas component because 3,871 SVG dots re-rendered on every keystroke.
