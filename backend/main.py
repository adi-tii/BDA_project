"""
REST API backend for the E-Commerce Sales Analysis project.

Serves the Hadoop MapReduce results (results/output/<job>/part-00000) as JSON
so a frontend can display them, and lets a client re-run the pipeline.

Run from the project root:
    uvicorn backend.main:app --reload --port 8000

Interactive API docs: http://localhost:8000/docs
"""
import os
import subprocess
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RESULTS_DIR = Path(os.environ.get("RETAIL_RESULTS_DIR", ROOT / "results"))
CORS_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "RETAIL_CORS_ORIGINS",
        "http://localhost:3000,http://localhost:5173,http://127.0.0.1:3000,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]
PIPELINE_ENABLED = os.environ.get("RETAIL_ENABLE_PIPELINE", "0") == "1"

JOBS = {
    "sales_by_product": int,
    "sales_by_country": int,
    "top_selling_products": int,
    "monthly_sales": int,
}

MONEY_JOBS = {"sales_by_product", "sales_by_country", "monthly_sales"}


class ResultStore:
    """Reads MapReduce output files and caches them until they change on disk."""

    def __init__(self, results_dir: Path):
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

    def last_updated(self):
        times = [self.path(j).stat().st_mtime for j in JOBS if self.path(j).exists()]
        if not times:
            return None
        return datetime.fromtimestamp(max(times), tz=timezone.utc).isoformat()

    def manifest(self):
        if not self.manifest_path.exists():
            return None
        try:
            import json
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
            import json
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


class PipelineRunner:
    """Runs the pipeline in a background thread; one run at a time."""

    def __init__(self, command_for_mode):
        self.command_for_mode = command_for_mode
        self._lock = threading.Lock()
        self.state = {"status": "idle", "mode": None, "started_at": None,
                      "finished_at": None, "return_code": None, "log_tail": []}

    def start(self, mode):
        if not self._lock.acquire(blocking=False):
            raise HTTPException(status_code=409, detail="Pipeline is already running.")
        self.state = {"status": "running", "mode": mode, "started_at": _now(),
                      "finished_at": None, "return_code": None, "log_tail": []}
        threading.Thread(target=self._run, args=(mode,), daemon=True).start()
        return self.state

    def _run(self, mode):
        try:
            with subprocess.Popen(self.command_for_mode(mode), cwd=ROOT, text=True,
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


def _default_command(mode):
    return [str(ROOT / "run_pipeline.sh"), mode]


def create_app(results_dir: Path = DEFAULT_RESULTS_DIR, pipeline_command=_default_command,
               pipeline_enabled: bool = PIPELINE_ENABLED, cors_origins=None):
    store = ResultStore(results_dir)
    runner = PipelineRunner(pipeline_command)

    app = FastAPI(
        title="E-Commerce Sales Analysis API",
        description="Verified Hadoop MapReduce results for the synthetic retail scalability benchmark. Results are not actual business-performance observations.",
        version="1.0.0",
    )
    app.add_middleware(CORSMiddleware, allow_origins=cors_origins or CORS_ORIGINS,
                       allow_methods=["*"], allow_headers=["*"])

    graphs_dir = Path(results_dir) / "graphs"
    graphs_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/graphs", StaticFiles(directory=graphs_dir), name="graphs")

    @app.get("/api/health", tags=["meta"])
    def health():
        return {"status": "ok", "results": store.status(runner.state["status"])}

    @app.get("/api/summary", tags=["results"])
    def summary():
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
                            search: Optional[str] = Query(None, min_length=1)):
        """Job 1 - Sales by Product: products ranked by total revenue."""
        data = store.load("sales_by_product")
        total = sum(data.values())
        return [{"rank": i, "product": _pretty(k), "product_raw": k,
                 "stock_code": _stock_code(k),
                 "revenue": _money(v),
                 "share_pct": round(100 * v / total, 2)}
                for i, (k, v) in enumerate(_ranked(data, top, search), 1)]

    @app.get("/api/products/quantity", tags=["results"])
    def products_by_quantity(top: int = Query(10, ge=1, le=5000),
                             search: Optional[str] = Query(None, min_length=1)):
        """Job 3 - Top-Selling Products: products ranked by units sold."""
        data = store.load("top_selling_products")
        total = sum(data.values())
        return [{"rank": i, "product": _pretty(k), "product_raw": k, "units_sold": v,
                 "stock_code": _stock_code(k),
                 "share_pct": round(100 * v / total, 2)}
                for i, (k, v) in enumerate(_ranked(data, top, search), 1)]

    @app.get("/api/countries", tags=["results"])
    def countries(top: int = Query(50, ge=1, le=500)):
        """Job 2 - Sales by Country: countries ranked by total revenue."""
        data = store.load("sales_by_country")
        total = sum(data.values())
        return [{"rank": i, "country": k, "revenue": _money(v),
                 "share_pct": round(100 * v / total, 2)}
                for i, (k, v) in enumerate(_ranked(data, top), 1)]

    @app.get("/api/monthly", tags=["results"])
    def monthly():
        """Job 4 - Monthly Sales: revenue per month with month-over-month change."""
        data = sorted(store.load("monthly_sales").items())
        rows, prev = [], None
        for month, revenue in data:
            change = None if prev is None else round(100 * (revenue - prev) / prev, 2)
            rows.append({"month": month, "revenue": _money(revenue), "change_pct": change})
            prev = revenue
        return rows

    @app.get("/api/graphs", tags=["results"])
    def graphs():
        """URLs of the generated Matplotlib charts."""
        return [{"name": p.stem, "url": f"/graphs/{p.name}"}
                for p in sorted(graphs_dir.glob("*.png"))]

    @app.get("/api/data-quality", tags=["results"])
    def data_quality():
        """Cleaning counts, rejection reasons and policy from the data cleaner."""
        return store.data_quality()

    @app.post("/api/pipeline/run", status_code=202, tags=["pipeline"])
    def run_pipeline(mode: Literal["local", "hadoop"] = "local"):
        """Start clean -> MapReduce -> verify -> graphs in the background."""
        if not pipeline_enabled:
            raise HTTPException(status_code=403, detail="Pipeline execution is disabled.")
        return runner.start(mode)

    @app.get("/api/pipeline/status", tags=["pipeline"])
    def pipeline_status():
        return {**runner.state, "results": store.status(runner.state["status"])}

    return app


app = create_app()