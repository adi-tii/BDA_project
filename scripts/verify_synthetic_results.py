#!/usr/bin/env python3
import os
import sys
from pathlib import Path
from decimal import Decimal, ROUND_HALF_UP
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(os.environ.get("RETAIL_INPUT_PATH", ROOT / "data/synthetic/retail_5gb")).resolve()
OUT = Path(os.environ.get("RETAIL_OUTPUT_DIR", ROOT / "results/output")).resolve()
COLUMNS = [
    "InvoiceNo", "StockCode", "Description", "Quantity",
    "InvoiceDate", "UnitPrice", "CustomerID", "Country"
]

def minor_units(value):
    return int(Decimal(str(value)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    ) * 100)

# Accumulate independent aggregates in manageable chunks.
aggregates = {
    "sales_by_product": {},
    "sales_by_country": {},
    "top_selling_products": {},
    "monthly_sales": {},
}

INPUT_FILES = sorted(DATA.glob("part-*.tsv")) if DATA.is_dir() else [DATA]
if not INPUT_FILES or any(not path.is_file() for path in INPUT_FILES):
    raise SystemExit(f"No readable TSV input files found at {DATA}")

for path in INPUT_FILES:
    for chunk in pd.read_csv(
        path, sep="\t", header=None, names=COLUMNS,
        keep_default_na=False, quoting=3,
        dtype={"StockCode": str, "Description": str, "Country": str},
        chunksize=100_000,
    ):
        quantity = pd.to_numeric(chunk["Quantity"]).astype("int64")
        price_minor = chunk["UnitPrice"].map(minor_units)
        revenue = quantity * price_minor
        product = chunk["StockCode"] + "|" + chunk["Description"]
        month = chunk["InvoiceDate"].str[:7]

        series = {
            "sales_by_product": revenue.groupby(product).sum(),
            "sales_by_country": revenue.groupby(chunk["Country"]).sum(),
            "top_selling_products": quantity.groupby(product).sum(),
            "monthly_sales": revenue.groupby(month).sum(),
        }
        for job, values in series.items():
            target = aggregates[job]
            for key, value in values.items():
                target[key] = target.get(key, 0) + int(value)

def read_output(job):
    result = {}
    path = OUT / job / "part-00000"
    with path.open(encoding="utf-8") as f:
        for line in f:
            key, sep, value = line.rstrip("\n").rpartition("\t")
            if not sep:
                raise ValueError(f"Malformed output row in {path}: {line!r}")
            result[key] = int(value)
    return result

failed = False
for job, expected in aggregates.items():
    actual = read_output(job)
    mismatches = {
        key: (expected.get(key, 0), actual.get(key, 0))
        for key in expected.keys() | actual.keys()
        if expected.get(key, 0) != actual.get(key, 0)
    }
    ok = not mismatches
    print(f"[{'PASS' if ok else 'FAIL'}] {job}: "
          f"expected_keys={len(expected)}, output_keys={len(actual)}, "
          f"mismatches={len(mismatches)}")
    if mismatches:
        print("First mismatches (expected, actual):",
              list(mismatches.items())[:5])
    failed |= not ok

revenue_totals = [
    sum(aggregates[job].values())
    for job in ("sales_by_product", "sales_by_country", "monthly_sales")
]
print(f"[{'PASS' if len(set(revenue_totals)) == 1 else 'FAIL'}] "
      f"Revenue totals agree: {revenue_totals}")
failed |= len(set(revenue_totals)) != 1

raise SystemExit(1 if failed else 0)
