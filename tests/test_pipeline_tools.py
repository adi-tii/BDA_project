"""Tests for the dataset-aware pipeline helpers: manifest writer and synthetic generator."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / "data" / "sample" / "online_retail_sample.tsv"


def run_manifest(dataset, results, input_path, months):
    (results / "output" / "monthly_sales").mkdir(parents=True)
    (results / "output" / "monthly_sales" / "part-00000").write_text("".join(f"{m}\t100\n" for m in months))
    subprocess.run([sys.executable, str(ROOT / "scripts" / "write_manifest.py"), "--dataset", dataset,
                    "--results-dir", str(results), "--input", str(input_path), "--mode", "local",
                    "--started-at", "2026-01-01T00:00:00Z", "--finished-at", "2026-01-01T00:00:05Z",
                    "--duration", "5", "--sha256", "abc"], check=True, capture_output=True)
    return json.loads((results / "run_manifest.json").read_text())


class ManifestTest(unittest.TestCase):
    def test_real_manifest_marks_partial_december_and_uses_relative_input(self):
        with tempfile.TemporaryDirectory() as tmp:
            m = run_manifest("real", Path(tmp), SAMPLE, ["2010-12", "2011-11", "2011-12"])
        self.assertEqual((m["dataset_type"], m["partial_months"]), ("real", ["2011-12"]))
        self.assertFalse(Path(m["input_path"]).is_absolute())
        self.assertEqual(m["input_sha256"], "abc")  # field name read by the UI

    def test_legacy_shifted_synthetic_flags_edge_months_as_artifacts(self):
        with tempfile.TemporaryDirectory() as tmp:
            m = run_manifest("synthetic", Path(tmp), Path(tmp) / "no-such-dir", ["2011-12", "2012-01", "2019-12"])
        self.assertEqual(m["date_mode"], "shift")
        self.assertEqual(m["partial_months"], ["2011-12", "2019-12"])
        self.assertTrue(any("artifacts" in w for w in m["warnings"]))


class GeneratorDateModeTest(unittest.TestCase):
    def generate(self, *extra):
        out = Path(tempfile.mkdtemp())
        subprocess.run([sys.executable, str(ROOT / "scripts" / "generate_synthetic_data.py"), "--source", str(SAMPLE),
                        "--output", str(out), "--target-bytes", "400000", "--partition-bytes", "200000",
                        "--headroom-bytes", "1", *extra], check=True, capture_output=True)
        months = {line.split("\t")[4][:7] for p in out.glob("part-*.tsv") for line in p.read_text().splitlines()}
        return months, json.loads((out / "manifest.json").read_text())

    def test_default_preserves_original_dates(self):
        months, manifest = self.generate()
        self.assertTrue(months <= {f"2010-12", *(f"2011-{m:02d}" for m in range(1, 13))})
        self.assertEqual(manifest["date_mode"], "preserve")

    def test_shift_mode_spreads_dates_over_many_years(self):
        months, manifest = self.generate("--date-mode", "shift")
        self.assertGreater(len({m[:4] for m in months}), 3)
        self.assertEqual(manifest["date_mode"], "shift")


if __name__ == "__main__":
    unittest.main()
