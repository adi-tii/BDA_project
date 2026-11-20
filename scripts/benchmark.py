#!/usr/bin/env python3
"""
Benchmark a verified local MapReduce run without overwriting published results.

Usage:
  python scripts/benchmark.py [input.tsv] [--label sample-5000]
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INPUT = ROOT / "data" / "sample" / "online_retail_sample.tsv"
BENCHMARK_CSV = ROOT / "results" / "real" / "summary" / "benchmark.csv"
JOBS = ("sales_by_product", "sales_by_country", "top_selling_products", "monthly_sales")


def count_lines(path):
    with open(path, "rb") as f:
        return sum(1 for _ in f)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run(cmd, env):
    started = time.perf_counter()
    proc = subprocess.run(cmd, cwd=ROOT, env=env, text=True,
                          capture_output=True, check=False)
    return proc, time.perf_counter() - started


def append_row(row):
    BENCHMARK_CSV.parent.mkdir(parents=True, exist_ok=True)
    exists = BENCHMARK_CSV.exists()
    with open(BENCHMARK_CSV, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(row))
        if not exists:
            writer.writeheader()
        writer.writerow(row)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input", nargs="?", default=str(DEFAULT_INPUT))
    parser.add_argument("--label", default=None)
    parser.add_argument("--mode", choices=["local"], default="local")
    args = parser.parse_args()

    input_path = Path(args.input).resolve()
    if not input_path.exists():
        sys.exit(f"Input not found: {input_path}")

    out_dir = Path(tempfile.mkdtemp(prefix="retail-benchmark-", dir="/tmp"))
    env = os.environ.copy()
    env["RETAIL_OUTPUT_DIR"] = str(out_dir)
    env.setdefault("MPLCONFIGDIR", "/tmp/matplotlib-retail")
    started = datetime.now(timezone.utc).isoformat()
    try:
        proc, mapreduce_seconds = run(["./run_local.sh", str(input_path)], env)
        if proc.returncode != 0:
            sys.stderr.write(proc.stdout + proc.stderr)
            sys.exit(proc.returncode)

        verify_proc, verify_seconds = run([sys.executable, "scripts/verify_results.py", str(input_path)], env)
        verification_status = "passed" if verify_proc.returncode == 0 else "failed"
        if verify_proc.returncode != 0:
            sys.stderr.write(verify_proc.stdout + verify_proc.stderr)

        key_counts = {
            f"{job}_keys": count_lines(out_dir / job / "part-00000")
            for job in JOBS
        }
        row = {
            "run_at": started,
            "label": args.label or input_path.name,
            "mode": args.mode,
            "input_file": str(input_path),
            "input_sha256": sha256(input_path),
            "input_records": count_lines(input_path),
            "input_bytes": input_path.stat().st_size,
            "mapreduce_seconds": f"{mapreduce_seconds:.3f}",
            "verification_seconds": f"{verify_seconds:.3f}",
            "total_seconds": f"{mapreduce_seconds + verify_seconds:.3f}",
            "verification_status": verification_status,
            "python": platform.python_version(),
            "platform": platform.platform(),
            "reducer_count": os.environ.get("NUM_REDUCERS", "1"),
            **key_counts,
        }
        append_row(row)
        print(f"Benchmark written to {BENCHMARK_CSV}")
        print(row)
        sys.exit(0 if verify_proc.returncode == 0 else verify_proc.returncode)
    finally:
        shutil.rmtree(out_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
