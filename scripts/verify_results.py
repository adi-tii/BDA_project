#!/usr/bin/env python3
"""
Cross-check MapReduce output against independently computed pandas aggregates.

Revenue values are compared as integer minor units. There is no floating-point
tolerance: a one-penny mismatch fails verification.
"""
from __future__ import annotations

import os
import sys
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_INPUT = os.path.join(ROOT, "data", "cleaned", "online_retail_clean.tsv")
OUTPUT_DIR = os.environ.get("RETAIL_OUTPUT_DIR", os.path.join(ROOT, "results", "output"))
COLUMNS = ["InvoiceNo", "StockCode", "Description", "Quantity",
           "InvoiceDate", "UnitPrice", "CustomerID", "Country"]


def price_to_minor_units(value):
    try:
        return int(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) * 100)
    except (InvalidOperation, ValueError):
        raise ValueError(f"Invalid UnitPrice: {value!r}")


def product_key(row):
    return f"{row.StockCode}|{row.Description}"


def load_mr_output(job, cast=int):
    path = os.path.join(OUTPUT_DIR, job, "part-00000")
    values = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            key, sep, value = line.rstrip("\n").rpartition("\t")
            if not sep:
                raise ValueError(f"Malformed MapReduce output in {path}: {line!r}")
            values[key] = cast(value)
    return pd.Series(values, dtype="int64")


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_INPUT
    df = pd.read_csv(src, sep="\t", header=None, names=COLUMNS,
                     keep_default_na=False, quoting=3,
                     dtype={"InvoiceNo": str, "StockCode": str, "Description": str,
                            "Country": str, "CustomerID": str})
    df["Quantity"] = df["Quantity"].astype(int)
    df["UnitPriceMinor"] = df["UnitPrice"].map(price_to_minor_units)
    df["RevenueMinor"] = df["Quantity"] * df["UnitPriceMinor"]
    df["Month"] = df["InvoiceDate"].str[:7]
    df["ProductKey"] = df.apply(product_key, axis=1)

    expected = {
        "sales_by_product": df.groupby("ProductKey")["RevenueMinor"].sum(),
        "sales_by_country": df.groupby("Country")["RevenueMinor"].sum(),
        "top_selling_products": df.groupby("ProductKey")["Quantity"].sum(),
        "monthly_sales": df.groupby("Month")["RevenueMinor"].sum(),
    }

    failed = False
    for job, exp in expected.items():
        got = load_mr_output(job)
        all_keys = exp.index.union(got.index)
        diff = got.reindex(all_keys, fill_value=0) - exp.reindex(all_keys, fill_value=0)
        bad = diff[diff != 0]
        ok = bad.empty
        failed |= not ok
        print(f"[{'PASS' if ok else 'FAIL'}] {job:<22} keys={len(got):>5}  "
              f"value/key mismatches={len(bad)}")
        if not ok:
            print(bad.head(10).to_string())

    totals = {
        "product": int(expected["sales_by_product"].sum()),
        "country": int(expected["sales_by_country"].sum()),
        "monthly": int(expected["monthly_sales"].sum()),
    }
    invariant_ok = len(set(totals.values())) == 1
    failed |= not invariant_ok
    print(f"[{'PASS' if invariant_ok else 'FAIL'}] cross-aggregation totals {totals}")
    print(f"\nTotal revenue (cleaned data): {totals['product'] / 100:,.2f}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
