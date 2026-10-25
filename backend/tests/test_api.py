"""
API tests. They use a small fake results/ folder, so they don't need the
dataset or Hadoop.

Run from the project root: python3 -m unittest discover backend/tests
"""
import sys
import inspect
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import get_args

from fastapi import HTTPException
from fastapi.params import Query as QueryParam

from backend.main import create_app

FAKE_OUTPUT = {
    "sales_by_product": "22086|PAPER CHAIN KIT 50'S CHRISTMAS\t30000\n22423|REGENCY CAKESTAND 3 TIER\t50000\n23084|RABBIT NIGHT LIGHT\t20000\n",
    "top_selling_products": "22086|PAPER CHAIN KIT 50'S CHRISTMAS\t60\n22423|REGENCY CAKESTAND 3 TIER\t40\n23084|RABBIT NIGHT LIGHT\t100\n",
    "sales_by_country": "France\t10000\nGermany\t15000\nUnited Kingdom\t75000\n",
    "monthly_sales": "2011-01\t40000\n2010-12\t20000\n2011-02\t40000\n",
}


def make_results_dir(jobs=FAKE_OUTPUT):
    tmp = Path(tempfile.mkdtemp())
    for job, content in jobs.items():
        (tmp / "output" / job).mkdir(parents=True)
        (tmp / "output" / job / "part-00000").write_text(content)
    (tmp / "graphs").mkdir()
    (tmp / "graphs" / "1_sales_by_product.png").write_bytes(b"\x89PNG fake")
    (tmp / "run_manifest.json").write_text('{"verification_status":"passed"}')
    (tmp / "data_quality_report.json").write_text(
        '{"counts":{"input_rows":10,"output_rows":8,"rows_removed":2},'
        '"rejected_rows_by_reason":{"missing_customer_id":2}}')
    return tmp


class DirectAppClient:
    def __init__(self, app):
        self.app = app

    def _route(self, method, path):
        for route in self.app.routes:
            if getattr(route, "path", None) == path and method in getattr(route, "methods", set()):
                return route
        raise AssertionError(f"Route not found: {method} {path}")

    def _call(self, method, path, params=None, headers=None):
        route = self._route(method, path)
        params = params or {}
        kwargs = {}
        for name, parameter in inspect.signature(route.endpoint).parameters.items():
            default = parameter.default
            if name in params:
                kwargs[name] = params[name]
            elif isinstance(default, QueryParam):
                kwargs[name] = default.default
            elif default is not parameter.empty:
                kwargs[name] = default
        try:
            body = route.endpoint(**kwargs)
            response_headers = {}
            origin = (headers or {}).get("Origin")
            cors = self.app.user_middleware[0].kwargs
            if origin and origin in cors.get("allow_origins", []):
                response_headers["access-control-allow-origin"] = origin
            return SimpleNamespace(status_code=route.status_code or 200, json=lambda: body,
                                   headers=response_headers)
        except HTTPException as exc:
            detail = exc.detail
            return SimpleNamespace(status_code=exc.status_code,
                                   json=lambda: {"detail": detail}, headers={})

    def get(self, url, **kwargs):
        path, _, query = url.partition("?")
        params = {}
        if query:
            for item in query.split("&"):
                key, _, value = item.partition("=")
                params[key] = int(value) if key == "top" and value.isdigit() else value
        return self._call("GET", path, params=params, headers=kwargs.get("headers"))

    def post(self, url, **kwargs):
        path, _, query = url.partition("?")
        params = {}
        if query:
            for item in query.split("&"):
                key, _, value = item.partition("=")
                params[key] = value
        return self._call("POST", path, params=params)


class ResultsApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = DirectAppClient(create_app(make_results_dir()))

    def test_health(self):
        body = self.client.get("/api/health").json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(len(body["results"]["jobs_available"]), 4)
        self.assertEqual(body["results"]["state"], "verified")

    def test_summary(self):
        body = self.client.get("/api/summary").json()
        self.assertEqual(body["total_revenue"], 1000.0)
        self.assertEqual(body["total_units_sold"], 200)
        self.assertEqual(body["top_product_by_revenue"]["product"], "Regency Cakestand 3 Tier")
        self.assertEqual(body["top_product_by_revenue"]["stock_code"], "22423")
        self.assertEqual(body["top_product_by_quantity"]["product"], "Rabbit Night Light")
        self.assertEqual(body["top_country"], {"country": "United Kingdom",
                                               "revenue": 750.0, "share_pct": 75.0})
        self.assertEqual(body["best_month"]["month"], "2011-01")  # ties break alphabetically

    def test_products_by_revenue_ranked_and_limited(self):
        body = self.client.get("/api/products/revenue?top=2").json()
        self.assertEqual([r["product_raw"] for r in body],
                         ["22423|REGENCY CAKESTAND 3 TIER", "22086|PAPER CHAIN KIT 50'S CHRISTMAS"])
        self.assertEqual(body[0], {"rank": 1, "product": "Regency Cakestand 3 Tier",
                                   "product_raw": "22423|REGENCY CAKESTAND 3 TIER",
                                   "stock_code": "22423",
                                   "revenue": 500.0, "share_pct": 50.0})

    def test_product_search(self):
        body = self.client.get("/api/products/quantity?search=rabbit").json()
        self.assertEqual(body, [{"rank": 1, "product": "Rabbit Night Light",
                                 "product_raw": "23084|RABBIT NIGHT LIGHT",
                                 "stock_code": "23084", "units_sold": 100,
                                 "share_pct": 50.0}])

    def test_product_search_matches_stock_code(self):
        body = self.client.get("/api/products/quantity?search=22086").json()
        self.assertEqual(body, [{"rank": 1, "product": "Paper Chain Kit 50's Christmas",
                                 "product_raw": "22086|PAPER CHAIN KIT 50'S CHRISTMAS",
                                 "stock_code": "22086", "units_sold": 60,
                                 "share_pct": 30.0}])

    def test_countries(self):
        body = self.client.get("/api/countries").json()
        self.assertEqual([r["country"] for r in body], ["United Kingdom", "Germany", "France"])

    def test_monthly_sorted_with_change(self):
        body = self.client.get("/api/monthly").json()
        self.assertEqual(body, [
            {"month": "2010-12", "revenue": 200.0, "change_pct": None},
            {"month": "2011-01", "revenue": 400.0, "change_pct": 100.0},
            {"month": "2011-02", "revenue": 400.0, "change_pct": 0.0},
        ])

    def test_graphs_listed_and_served(self):
        body = self.client.get("/api/graphs").json()
        self.assertEqual(body, [{"name": "1_sales_by_product",
                                 "url": "/graphs/1_sales_by_product.png"}])
        self.assertTrue((make_results_dir() / body[0]["url"].lstrip("/")).exists())

    def test_data_quality(self):
        body = self.client.get("/api/data-quality").json()
        self.assertEqual(body["counts"], {"input_rows": 10, "output_rows": 8, "rows_removed": 2})
        self.assertEqual(body["rejected_rows_by_reason"], {"missing_customer_id": 2})

    def test_invalid_top_constraint_declared(self):
        route = self.client._route("GET", "/api/products/revenue")
        top = inspect.signature(route.endpoint).parameters["top"].default
        ge = next(meta.ge for meta in top.metadata if hasattr(meta, "ge"))
        le = next(meta.le for meta in top.metadata if hasattr(meta, "le"))
        self.assertEqual((ge, le), (1, 5000))

    def test_cors_header(self):
        resp = self.client.get("/api/health", headers={"Origin": "http://localhost:3000"})
        self.assertEqual(resp.headers.get("access-control-allow-origin"), "http://localhost:3000")

    def test_untrusted_cors_origin_not_allowed(self):
        resp = self.client.get("/api/health", headers={"Origin": "https://example.com"})
        self.assertIsNone(resp.headers.get("access-control-allow-origin"))


class MissingResultsTest(unittest.TestCase):
    def test_returns_503_before_pipeline_has_run(self):
        client = DirectAppClient(create_app(make_results_dir(jobs={})))
        resp = client.get("/api/summary")
        self.assertEqual(resp.status_code, 503)
        self.assertIn("Run the pipeline", resp.json()["detail"])

    def test_data_quality_missing_returns_404(self):
        results = make_results_dir()
        (results / "data_quality_report.json").unlink()
        resp = DirectAppClient(create_app(results)).get("/api/data-quality")
        self.assertEqual(resp.status_code, 404)
        self.assertIn("Run the pipeline", resp.json()["detail"])

    def test_data_quality_malformed_returns_500(self):
        results = make_results_dir()
        (results / "data_quality_report.json").write_text("{not json")
        self.assertEqual(DirectAppClient(create_app(results)).get("/api/data-quality").status_code, 500)

    def test_malformed_output_returns_500(self):
        client = DirectAppClient(create_app(make_results_dir(jobs={
            **FAKE_OUTPUT,
            "sales_by_country": "France\tnot-pence\n",
        })))
        self.assertEqual(client.get("/api/countries").status_code, 500)


class PipelineApiTest(unittest.TestCase):
    def wait_until_done(self, client):
        for _ in range(100):
            state = client.get("/api/pipeline/status").json()
            if state["status"] != "running":
                return state
            time.sleep(0.05)
        self.fail("pipeline did not finish")

    def test_run_success(self):
        cmd = lambda mode: [sys.executable, "-c", f"print('running {mode}')"]
        client = DirectAppClient(create_app(make_results_dir(), pipeline_command=cmd, pipeline_enabled=True))
        self.assertEqual(client.get("/api/pipeline/status").json()["status"], "idle")

        resp = client.post("/api/pipeline/run?mode=local")
        self.assertEqual(resp.status_code, 202)
        state = self.wait_until_done(client)
        self.assertEqual(state["status"], "succeeded")
        self.assertEqual(state["log_tail"], ["running local"])

    def test_run_failure_reported(self):
        cmd = lambda mode: [sys.executable, "-c", "import sys; sys.exit(3)"]
        client = DirectAppClient(create_app(make_results_dir(), pipeline_command=cmd, pipeline_enabled=True))
        client.post("/api/pipeline/run")
        state = self.wait_until_done(client)
        self.assertEqual((state["status"], state["return_code"]), ("failed", 3))

    def test_concurrent_run_rejected(self):
        cmd = lambda mode: [sys.executable, "-c", "import time; time.sleep(1)"]
        client = DirectAppClient(create_app(make_results_dir(), pipeline_command=cmd, pipeline_enabled=True))
        self.assertEqual(client.post("/api/pipeline/run").status_code, 202)
        self.assertEqual(client.post("/api/pipeline/run").status_code, 409)
        self.wait_until_done(client)

    def test_invalid_mode_rejected(self):
        route = DirectAppClient(create_app(make_results_dir()))._route("POST", "/api/pipeline/run")
        self.assertEqual(set(get_args(inspect.signature(route.endpoint).parameters["mode"].annotation)),
                         {"local", "hadoop"})

    def test_pipeline_disabled_by_default(self):
        client = DirectAppClient(create_app(make_results_dir()))
        self.assertEqual(client.post("/api/pipeline/run").status_code, 403)


def make_multi_results_dir(real_complete=True):
    """results/<dataset>/ layout with a real and a synthetic dataset."""
    base = Path(tempfile.mkdtemp())
    for name in (("real", "synthetic") if real_complete else ("synthetic",)):
        d = make_results_dir()
        target = base / name
        d.rename(target)
    if real_complete:
        (base / "real" / "run_manifest.json").write_text(
            '{"verification_status":"passed","dataset_type":"real","partial_months":["2011-01"]}')
    (base / "synthetic" / "run_manifest.json").write_text(
        '{"verification_status":"passed","dataset_type":"synthetic_benchmark","date_mode":"shift",'
        '"warnings":["dates shifted"],"first_month":"2010-12","last_month":"2011-02"}')
    return base


class MultiDatasetApiTest(unittest.TestCase):
    def test_default_is_real_when_available(self):
        client = DirectAppClient(create_app(make_multi_results_dir()))
        body = client.get("/api/datasets").json()
        self.assertEqual(body["default"], "real")
        self.assertEqual([d["id"] for d in body["datasets"]], ["real", "synthetic"])

    def test_default_falls_back_to_synthetic_when_real_missing(self):
        client = DirectAppClient(create_app(make_multi_results_dir(real_complete=False)))
        self.assertEqual(client.get("/api/datasets").json()["default"], "synthetic")
        self.assertEqual(client.get("/api/dataset").json()["id"], "synthetic")

    def test_dataset_metadata_flags_synthetic_trends_unreliable(self):
        client = DirectAppClient(create_app(make_multi_results_dir()))
        real = client.get("/api/dataset?dataset=real").json()
        synth = client.get("/api/dataset?dataset=synthetic").json()
        self.assertFalse(real["is_synthetic"])
        self.assertTrue(real["trend_reliable"])
        self.assertEqual(real["partial_months"], ["2011-01"])
        self.assertTrue(synth["is_synthetic"])
        self.assertFalse(synth["trend_reliable"])
        self.assertEqual(synth["warnings"], ["dates shifted"])

    def test_endpoints_are_scoped_to_dataset(self):
        base = make_multi_results_dir()
        (base / "synthetic" / "output" / "sales_by_country" / "part-00000").write_text("France\t99900\n")
        client = DirectAppClient(create_app(base))
        self.assertEqual(client.get("/api/countries?dataset=synthetic").json()[0]["country"], "France")
        self.assertEqual(client.get("/api/countries?dataset=real").json()[0]["country"], "United Kingdom")

    def test_unknown_dataset_is_404(self):
        client = DirectAppClient(create_app(make_multi_results_dir()))
        self.assertEqual(client.get("/api/summary?dataset=nope").status_code, 404)

    def test_graph_urls_are_namespaced_and_cache_busted(self):
        client = DirectAppClient(create_app(make_multi_results_dir()))
        url = client.get("/api/graphs?dataset=synthetic").json()[0]["url"]
        self.assertTrue(url.startswith("/graphs/synthetic/1_sales_by_product.png?v="))

    def test_graph_route_rejects_traversal_and_unknown_dataset(self):
        client = DirectAppClient(create_app(make_multi_results_dir()))
        route = client._route("GET", "/graphs/{dataset}/{name}")
        for dataset, name in (("real", "../run_manifest.json"), ("other", "1_sales_by_product.png"),
                              ("real", "missing.png")):
            with self.assertRaises(HTTPException) as ctx:
                route.endpoint(dataset=dataset, name=name)
            self.assertEqual(ctx.exception.status_code, 404)

    def test_pipeline_command_receives_dataset(self):
        seen = []
        def cmd(mode, dataset):
            seen.append((mode, dataset))
            return [sys.executable, "-c", "print('ok')"]
        client = DirectAppClient(create_app(make_multi_results_dir(), pipeline_command=cmd, pipeline_enabled=True))
        self.assertEqual(client.post("/api/pipeline/run?mode=local&dataset=synthetic").status_code, 202)
        for _ in range(100):
            if client.get("/api/pipeline/status").json()["status"] != "running":
                break
            time.sleep(0.05)
        self.assertEqual(seen, [("local", "synthetic")])


if __name__ == "__main__":
    unittest.main()