"""
REST API backend for the E-Commerce Sales Analysis project.

Serves the Hadoop MapReduce results (results/output/<job>/part-00000) as JSON
so a frontend can display them, and lets a client re-run the pipeline.

Run from the project root:
    uvicorn backend.main:app --reload --port 8000

Interactive API docs: http://localhost:8000/docs
"""
import json
import os
import re
import subprocess
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RESULTS_DIR = Path(os.environ.get("RETAIL_RESULTS_DIR", ROOT / "results"))
CORS_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "RETAIL_CORS_ORIGINS",
        "http://localhost:3000,http://localhost:5173,http://localhost:5174,"
        "http://127.0.0.1:3000,http://127.0.0.1:5173,http://127.0.0.1:5174",
    ).split(",")
    if origin.strip()
]
PIPELINE_ENABLED = os.environ.get("RETAIL_ENABLE_PIPELINE", "0") == "1"
DEFAULT_DATASET = os.environ.get("RETAIL_DEFAULT_DATASET")
DATASET_IDS = ("real", "synthetic")  # results/<id>/ folders; a flat results/ folder is "legacy" mode
DatasetId = Literal["real", "synthetic"]

JOBS = {
    "sales_by_product": int,
    "sales_by_country": int,
    "top_selling_products": int,
    "monthly_sales": int,
}

MONEY_JOBS = {"sales_by_product", "sales_by_country", "monthly_sales"}


class ResultStore:
    """Reads MapReduce output files and caches them until they change on disk."""

    def __init__(self, results_dir: Path, dataset_id: str = "default"):
        self.dataset_id = dataset_id
        self.results_dir = Path(results_dir)
        self.output_dir = Path(results_dir) / "output"
        self.manifest_path = Path(results_dir) / "run_manifest.json"
        self.data_quality_path = Path(results_dir) / "data_quality_report.json"
        self._cache = {}

    def path(self, job):
        return self.output_dir / job / "part-00000"

    def load(self, job):
        """Return {key: value} for a job, re-reading only if the file changed."""
        path = self.path(job)
        if not path.exists():
            raise HTTPException(
                status_code=503,
                detail=f"No results for '{job}' yet. Run the pipeline first "
                       f"(POST /api/pipeline/run or ./run_pipeline.sh).")
        mtime = path.stat().st_mtime
        cached = self._cache.get(job)
        if cached and cached[0] == mtime:
            return cached[1]

        cast = JOBS[job]
        data = {}
        with open(path, encoding="utf-8") as f:
            for line in f:
                key, sep, value = line.rstrip("\n").rpartition("\t")
                if not sep:
                    raise HTTPException(status_code=500, detail=f"Malformed result row in {path}")
                try:
                    data[key] = cast(value)
                except ValueError as exc:
                    raise HTTPException(status_code=500, detail=f"Invalid result value in {path}") from exc
        self._cache[job] = (mtime, data)
        return data

    def complete(self):
        return all(self.path(j).exists() for j in JOBS)

    def last_updated(self):
        times = [self.path(j).stat().st_mtime for j in JOBS if self.path(j).exists()]
        if not times:
            return None
        return datetime.fromtimestamp(max(times), tz=timezone.utc).isoformat()

    def manifest(self):
        if not self.manifest_path.exists():
            return None
        try:
            return json.loads(self.manifest_path.read_text(encoding="utf-8"))
        except Exception:
            return {"verification_status": "invalid_manifest"}

    def data_quality(self):
        """Return the cleaner's data_quality_report.json as-is."""
        if not self.data_quality_path.exists():
            raise HTTPException(
                status_code=404,
                detail="No data-quality report yet. Run the pipeline first "
                       "(POST /api/pipeline/run or ./run_pipeline.sh).")
        try:
            return json.loads(self.data_quality_path.read_text(encoding="utf-8"))
        except ValueError as exc:
            raise HTTPException(status_code=500, detail="Invalid data-quality report") from exc

    def status(self, runner_status):
        available = [j for j in JOBS if self.path(j).exists()]
        if runner_status == "running":
            state = "running"
        elif len(available) != len(JOBS):
            state = "missing"
        else:
            manifest = self.manifest()
            state = "verified" if manifest and manifest.get("verification_status") == "passed" else "stale"
        return {"state": state, "jobs_available": available,
                "results_updated_at": self.last_updated(), "manifest": self.manifest()}


class DatasetRegistry:
    """Resolves ?dataset= to a ResultStore. results/real and results/synthetic hold one
    dataset each; a flat results/ folder (older layout) is served as the single 'default' dataset."""

    def __init__(self, base: Path):
        self.base = Path(base)
        self._stores = {}

    def ids(self):
        return [d for d in DATASET_IDS if (self.base / d).is_dir()]

    @property
    def legacy(self):
        return not self.ids()

    def _store(self, dataset_id, path):
        if dataset_id not in self._stores:
            self._stores[dataset_id] = ResultStore(path, dataset_id)
        return self._stores[dataset_id]

    def default_id(self):
        if self.legacy:
            return "default"
        ids = self.ids()
        if DEFAULT_DATASET in ids:
            return DEFAULT_DATASET
        return next((d for d in ids if self._store(d, self.base / d).complete()), ids[0])

    def get(self, dataset=None):
        if self.legacy:
            if dataset not in (None, "default"):
                raise HTTPException(status_code=404, detail=f"Unknown dataset '{dataset}'.")
            return self._store("default", self.base)
        dataset = dataset or self.default_id()
        if dataset not in self.ids():
            raise HTTPException(status_code=404, detail=f"Unknown or not-yet-generated dataset '{dataset}'. "
                                                        f"Available: {', '.join(self.ids())}.")
        return self._store(dataset, self.base / dataset)


def dataset_info(store, runner_status="idle"):
    """Describe a dataset for the UI: what it is, how far to trust month-level trends, warnings."""
    manifest = store.manifest() or {}
    ds_id = store.dataset_id
    dtype = manifest.get("dataset_type") or {"real": "real", "synthetic": "synthetic_benchmark"}.get(ds_id, "unknown")
    synthetic = dtype.startswith("synthetic")
    date_mode = manifest.get("date_mode", "shift") if synthetic else None
    labels = {"real": "Real data - UCI Online Retail", "synthetic_benchmark": "Synthetic benchmark"}
    return {
        "id": ds_id,
        "type": dtype,
        "is_synthetic": synthetic,
        "label": manifest.get("label") or labels.get(dtype, "Dataset"),
        "description": manifest.get("description"),
        "first_month": manifest.get("first_month"),
        "last_month": manifest.get("last_month"),
        "partial_months": manifest.get("partial_months", []),
        "date_mode": date_mode,
        "trend_reliable": not (synthetic and date_mode == "shift"),
        "warnings": manifest.get("warnings", []),
        "state": store.status(runner_status)["state"],
    }


class PipelineRunner:
    """Runs the pipeline in a background thread; one run at a time."""

    def __init__(self, command_for_mode):
        self.command_for_mode = command_for_mode
        self._lock = threading.Lock()
        self.state = {"status": "idle", "mode": None, "dataset": None, "started_at": None,
                      "finished_at": None, "return_code": None, "log_tail": []}

    def start(self, mode, dataset=None):
        if not self._lock.acquire(blocking=False):
            raise HTTPException(status_code=409, detail="Pipeline is already running.")
        self.state = {"status": "running", "mode": mode, "dataset": dataset, "started_at": _now(),
                      "finished_at": None, "return_code": None, "log_tail": []}
        threading.Thread(target=self._run, args=(mode, dataset), daemon=True).start()
        return self.state

    def _run(self, mode, dataset=None):
        try:
            command = self.command_for_mode(mode) if dataset is None else self.command_for_mode(mode, dataset)
            with subprocess.Popen(command, cwd=ROOT, text=True,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as proc:
                assert proc.stdout is not None
                for line in proc.stdout:
                    self.state["log_tail"] = (self.state["log_tail"] + [line.rstrip()])[-50:]
                proc.wait()
                self.state["return_code"] = proc.returncode
                self.state["status"] = "succeeded" if proc.returncode == 0 else "failed"
        except Exception as exc:  # e.g. script missing or not executable
            self.state["log_tail"].append(f"error: {exc}")
            self.state["status"] = "failed"
        finally:
            self.state["finished_at"] = _now()
            self._lock.release()


def _now():
    return datetime.now(timezone.utc).isoformat()


def _pretty(name):
    """'WHITE HANGING HEART' -> 'White Hanging Heart' (descriptions are upper-case)."""
    if "|" in name:
        name = name.split("|", 1)[1]
    return " ".join(w.capitalize() for w in name.lower().split())


def _stock_code(name):
    return name.split("|", 1)[0] if "|" in name else None


def _money(value_minor):
    return round(value_minor / 100, 2)


def _ranked(data, top, search=None):
    items = data.items()
    if search:
        items = [(k, v) for k, v in items if search.lower() in k.lower()]
    return sorted(items, key=lambda kv: (-kv[1], kv[0]))[:top]


def _default_command(mode, dataset=None):
    return [str(ROOT / "run_pipeline.sh"), mode] + (["--dataset", dataset] if dataset else [])


def create_app(results_dir: Path = DEFAULT_RESULTS_DIR, pipeline_command=_default_command,
               pipeline_enabled: bool = PIPELINE_ENABLED, cors_origins=None):
    registry = DatasetRegistry(results_dir)
    runner = PipelineRunner(pipeline_command)

    app = FastAPI(
        title="RetailIQ - Retail Sales Analytics API",
        description=("Verified Hadoop MapReduce results for two datasets: the real UCI Online Retail data and a "
                     "synthetic 5 GB scalability benchmark. Select one with ?dataset=real|synthetic. "
                     "Synthetic results are not business observations."),
        version="1.1.0",
    )
    app.add_middleware(CORSMiddleware, allow_origins=cors_origins or CORS_ORIGINS,
                       allow_methods=["*"], allow_headers=["*"])

    if registry.legacy:  # older flat layout: charts are served from results/graphs
        legacy_graphs = Path(results_dir) / "graphs"
        legacy_graphs.mkdir(parents=True, exist_ok=True)
        app.mount("/graphs", StaticFiles(directory=legacy_graphs), name="graphs")

    def graphs_dir_for(store):
        return store.results_dir / "graphs"

    @app.get("/graphs/{dataset}/{name}", include_in_schema=False)
    def graph_file(dataset: str, name: str):
        if dataset not in DATASET_IDS or not re.fullmatch(r"[\w.-]+\.png", name):
            raise HTTPException(status_code=404, detail="Not found")
        path = Path(results_dir) / dataset / "graphs" / name
        if not path.is_file():
            raise HTTPException(status_code=404, detail="Not found")
        return FileResponse(path, media_type="image/png", headers={"Cache-Control": "no-cache"})

    @app.get("/api/datasets", tags=["meta"])
    def datasets():
        """Datasets with results folders, with which one is the default."""
        ids = ["default"] if registry.legacy else registry.ids()
        return {"default": registry.default_id(),
                "datasets": [dataset_info(registry.get(i), runner.state["status"]) for i in ids]}

    @app.get("/api/dataset", tags=["meta"])
    def dataset(dataset: Optional[str] = Query(None)):
        """What the selected dataset is, and which months/trends can be trusted."""
        return dataset_info(registry.get(dataset), runner.state["status"])

    @app.get("/api/health", tags=["meta"])
    def health(dataset: Optional[str] = Query(None)):
        store = registry.get(dataset)
        return {"status": "ok", "dataset": store.dataset_id, "results": store.status(runner.state["status"])}

    @app.get("/api/summary", tags=["results"])
    def summary(dataset: Optional[str] = Query(None)):
        store = registry.get(dataset)
        product_rev = store.load("sales_by_product")
        product_qty = store.load("top_selling_products")
        country_rev = store.load("sales_by_country")
        monthly = store.load("monthly_sales")

        total_revenue_minor = sum(product_rev.values())
        top_product = _ranked(product_rev, 1)[0]
        top_seller = _ranked(product_qty, 1)[0]
        top_country = _ranked(country_rev, 1)[0]
        best_month = _ranked(monthly, 1)[0]
        return {
            "total_revenue": _money(total_revenue_minor),
            "total_units_sold": sum(product_qty.values()),
            "product_count": len(product_rev),
            "country_count": len(country_rev),
            "month_count": len(monthly),
            "top_product_by_revenue": {"product": _pretty(top_product[0]),
                                       "stock_code": _stock_code(top_product[0]),
                                       "revenue": _money(top_product[1])},
            "top_product_by_quantity": {"product": _pretty(top_seller[0]),
                                        "stock_code": _stock_code(top_seller[0]),
                                        "units_sold": top_seller[1]},
            "top_country": {"country": top_country[0], "revenue": _money(top_country[1]),
                            "share_pct": round(100 * top_country[1] / total_revenue_minor, 2)},
            "best_month": {"month": best_month[0], "revenue": _money(best_month[1])},
            "results_updated_at": store.last_updated(),
        }

    @app.get("/api/products/revenue", tags=["results"])
    def products_by_revenue(top: int = Query(10, ge=1, le=5000),
                            search: Optional[str] = Query(None, min_length=1),
                            dataset: Optional[str] = Query(None)):
        """Job 1 - Sales by Product: products ranked by total revenue."""
        data = registry.get(dataset).load("sales_by_product")
        total = sum(data.values())
        return [{"rank": i, "product": _pretty(k), "product_raw": k,
                 "stock_code": _stock_code(k),
                 "revenue": _money(v),
                 "share_pct": round(100 * v / total, 2)}
                for i, (k, v) in enumerate(_ranked(data, top, search), 1)]

    @app.get("/api/products/quantity", tags=["results"])
    def products_by_quantity(top: int = Query(10, ge=1, le=5000),
                             search: Optional[str] = Query(None, min_length=1),
                             dataset: Optional[str] = Query(None)):
        """Job 3 - Top-Selling Products: products ranked by units sold."""
        data = registry.get(dataset).load("top_selling_products")
        total = sum(data.values())
        return [{"rank": i, "product": _pretty(k), "product_raw": k, "units_sold": v,
                 "stock_code": _stock_code(k),
                 "share_pct": round(100 * v / total, 2)}
                for i, (k, v) in enumerate(_ranked(data, top, search), 1)]

    @app.get("/api/countries", tags=["results"])
    def countries(top: int = Query(50, ge=1, le=500), dataset: Optional[str] = Query(None)):
        """Job 2 - Sales by Country: countries ranked by total revenue."""
        data = registry.get(dataset).load("sales_by_country")
        total = sum(data.values())
        return [{"rank": i, "country": k, "revenue": _money(v),
                 "share_pct": round(100 * v / total, 2)}
                for i, (k, v) in enumerate(_ranked(data, top), 1)]

    @app.get("/api/monthly", tags=["results"])
    def monthly(dataset: Optional[str] = Query(None)):
        """Job 4 - Monthly Sales: revenue per month with month-over-month change."""
        data = sorted(registry.get(dataset).load("monthly_sales").items())
        rows, prev = [], None
        for month, revenue in data:
            change = None if prev is None else round(100 * (revenue - prev) / prev, 2)
            rows.append({"month": month, "revenue": _money(revenue), "change_pct": change})
            prev = revenue
        return rows

    @app.get("/api/graphs", tags=["results"])
    def graphs(dataset: Optional[str] = Query(None)):
        """URLs of the generated Matplotlib charts."""
        store = registry.get(dataset)
        pngs = sorted(graphs_dir_for(store).glob("*.png"))
        if registry.legacy:
            return [{"name": p.stem, "url": f"/graphs/{p.name}"} for p in pngs]
        return [{"name": p.stem, "url": f"/graphs/{store.dataset_id}/{p.name}?v={int(p.stat().st_mtime)}"}
                for p in pngs]

    @app.get("/api/data-quality", tags=["results"])
    def data_quality(dataset: Optional[str] = Query(None)):
        """Cleaning counts, rejection reasons and policy from the data cleaner."""
        return registry.get(dataset).data_quality()

    @app.post("/api/pipeline/run", status_code=202, tags=["pipeline"])
    def run_pipeline(mode: Literal["local", "hadoop"] = "local", dataset: Optional[DatasetId] = Query(None)):
        """Start [clean] -> MapReduce -> verify -> graphs for one dataset in the background."""
        if not pipeline_enabled:
            raise HTTPException(status_code=403, detail="Pipeline execution is disabled.")
        if registry.legacy and dataset is None:
            return runner.start(mode)
        return runner.start(mode, dataset or "real")

    @app.get("/api/pipeline/status", tags=["pipeline"])
    def pipeline_status(dataset: Optional[str] = Query(None)):
        store = registry.get(dataset)
        return {**runner.state, "results": store.status(runner.state["status"])}

    return app


app = create_app()