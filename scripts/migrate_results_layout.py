#!/usr/bin/env python3
"""One-off migration: flat results/ -> results/real/ + results/synthetic/.

Safe to re-run (does nothing once results/real or results/synthetic exists).
Moves, never deletes. Before this change the flat results/ folder held the 5 GB synthetic
run's output, so it becomes results/synthetic/; the Hadoop log and screenshots came from the
earlier real-data run, so they become results/real/. Charts and tables are regenerated so
they carry the new dataset labels. Re-run the real pipeline to repopulate results/real/.
"""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
R = ROOT / "results"


def move(src, dst):
    if src.exists():
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dst))
        print(f"moved {src.relative_to(ROOT)} -> {dst.relative_to(ROOT)}")


def main():
    if (R / "real").is_dir() or (R / "synthetic").is_dir():
        print("results/ already uses the per-dataset layout; nothing to do.")
        return
    old_manifest = {}
    if (R / "run_manifest.json").exists():
        old_manifest = json.loads((R / "run_manifest.json").read_text())
    is_synthetic = "synthetic" in old_manifest.get("dataset_type", "synthetic")

    synth, real = R / "synthetic", R / "real"
    real.mkdir(parents=True, exist_ok=True)
    if is_synthetic:
        synth.mkdir(parents=True, exist_ok=True)
        for name in ("output", "output.previous", "data_quality_report.json"):
            move(R / name, synth / name)
        for name in ("graphs", "summary"):  # regenerated below
            move(R / name, synth / name)
    else:
        for name in ("output", "output.previous", "data_quality_report.json", "graphs", "summary", "run_manifest.json"):
            move(R / name, real / name)
    for name in ("hadoop_run_log.txt", "hadoop_screenshots"):
        move(R / name, real / name)

    if is_synthetic and old_manifest:
        cmd = [sys.executable, str(ROOT / "scripts" / "write_manifest.py"), "--dataset", "synthetic",
               "--results-dir", str(synth), "--input", old_manifest.get("input_path", str(ROOT / "data/synthetic/retail_5gb")),
               "--mode", old_manifest.get("execution_mode", "hadoop"),
               "--started-at", old_manifest.get("started_at", ""), "--finished-at", old_manifest.get("finished_at", ""),
               "--duration", str(old_manifest.get("duration_seconds", 0)),
               "--sha256", old_manifest.get("input_sha256_manifest", old_manifest.get("input_sha256", ""))]
        subprocess.run(cmd, check=True)
        (R / "run_manifest.json").unlink()
        env = {**os.environ, "RETAIL_DATASET_TYPE": "synthetic", "RETAIL_RESULTS_DIR": str(synth)}
        subprocess.run([sys.executable, str(ROOT / "scripts" / "visualize.py")], check=True, env=env)
    if (R / "synthetic_output").exists():
        print("note: results/synthetic_output is a duplicate of the synthetic output; it can be deleted.")
    print("Done. Run ./run_pipeline.sh hadoop --dataset real to populate results/real/.")


if __name__ == "__main__":
    main()
