#!/usr/bin/env python3
"""
Clean and reconcile the UCI Online Retail dataset.

The source data has no direct cancellation-to-original-invoice link. This
script therefore uses a conservative policy: a cancellation removes an original
sale only when exactly one prior sale matches customer, stock code, absolute
quantity, unit price and chronology. Ambiguous and unmatched cancellations are
reported instead of guessed.

Output columns (tab-separated, no header):
  InvoiceNo  StockCode  Description  Quantity  InvoiceDate  UnitPrice  CustomerID  Country
"""
from __future__ import annotations

import json
import os
import sys
from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_INPUT = os.path.join(ROOT, "data", "raw", "Online Retail.xlsx")
DEFAULT_OUTPUT = os.path.join(ROOT, "data", "cleaned", "online_retail_clean.tsv")
SAMPLE_OUTPUT = os.path.join(ROOT, "data", "sample", "online_retail_sample.tsv")
DEFAULT_REPORT = os.environ.get("RETAIL_REPORT_PATH", os.path.join(ROOT, "results", "real", "data_quality_report.json"))

NON_PRODUCT_CODES = {
    "POST", "DOT", "M", "m", "C2", "D", "S", "B", "CRUK", "PADS",
    "BANK CHARGES", "AMAZONFEE", "ADJUST", "ADJUST2",
}

COLUMNS = ["InvoiceNo", "StockCode", "Description", "Quantity",
           "InvoiceDate", "UnitPrice", "CustomerID", "Country"]


def clean_text(series):
    return (series.astype(str)
            .str.replace(r"[\t\r\n]+", " ", regex=True)
            .str.strip())


def price_to_minor_units(value):
    try:
        amount = Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        return None
    return int(amount * 100)


def customer_key(value):
    if pd.isna(value):
        return None
    try:
        return str(int(float(value)))
    except (TypeError, ValueError):
        return None


def _normalise_base_fields(df):
    df = df.copy()
    df["InvoiceNo"] = clean_text(df["InvoiceNo"])
    df["StockCode"] = clean_text(df["StockCode"])
    df["Country"] = clean_text(df["Country"])
    df["Description"] = clean_text(df["Description"].fillna(""))
    df["InvoiceDate"] = pd.to_datetime(df["InvoiceDate"], errors="coerce")
    df["Quantity"] = pd.to_numeric(df["Quantity"], errors="coerce")
    df["UnitPriceMinor"] = df["UnitPrice"].map(price_to_minor_units)
    df["CustomerKey"] = df["CustomerID"].map(customer_key)
    df["IsCancellation"] = df["InvoiceNo"].str.startswith("C", na=False)
    return df


def reconcile_cancellations(df):
    sales = df[~df["IsCancellation"]].copy()
    cancellations = df[df["IsCancellation"]].copy()
    sales["_matched_by_cancel"] = False
    matched_sale_indices = set()
    outcomes = Counter()

    buckets = defaultdict(list)
    matchable_sales = sales[sales["Quantity"] > 0].dropna(
        subset=["Quantity", "CustomerKey", "InvoiceDate", "UnitPriceMinor"])
    for idx, row in matchable_sales.iterrows():
        key = (row["CustomerKey"], row["StockCode"], int(row["Quantity"]),
               int(row["UnitPriceMinor"]))
        buckets[key].append(idx)

    for key in buckets:
        buckets[key].sort(key=lambda i: (sales.at[i, "InvoiceDate"], i), reverse=True)

    for idx, row in cancellations.sort_values("InvoiceDate", kind="stable").iterrows():
        if pd.isna(row["CustomerKey"]):
            outcomes["cancellation_missing_customer"] += 1
            continue
        if pd.isna(row["InvoiceDate"]) or pd.isna(row["Quantity"]) or row["UnitPriceMinor"] is None:
            outcomes["cancellation_invalid_fields"] += 1
            continue
        key = (row["CustomerKey"], row["StockCode"], abs(int(row["Quantity"])),
               int(row["UnitPriceMinor"]))
        candidates = [
            sale_idx for sale_idx in buckets.get(key, [])
            if sale_idx not in matched_sale_indices
            and sales.at[sale_idx, "InvoiceDate"] <= row["InvoiceDate"]
        ]
        if len(candidates) == 1:
            matched_sale_indices.add(candidates[0])
            outcomes["matched_cancellations"] += 1
        elif len(candidates) == 0:
            outcomes["unmatched_cancellations"] += 1
        else:
            outcomes["ambiguous_cancellations"] += 1

    if matched_sale_indices:
        sales.loc[list(matched_sale_indices), "_matched_by_cancel"] = True
    return sales, outcomes


def clean(df):
    df = _normalise_base_fields(df)
    stats = Counter({"input_rows": len(df)})
    rejected = Counter()

    duplicate_mask = df.duplicated(keep="first")
    stats["duplicate_records"] = int(duplicate_mask.sum())
    df = df[~duplicate_mask].copy()

    sales, cancel_stats = reconcile_cancellations(df)
    stats.update(cancel_stats)
    rejected["cancellation_rows"] = int(df["IsCancellation"].sum())
    rejected["matched_cancelled_sales"] = int(sales["_matched_by_cancel"].sum())

    sales = sales[~sales["_matched_by_cancel"]].copy()

    masks = {
        "missing_description": sales["Description"].eq("") | sales["Description"].eq("nan"),
        "missing_invoice_date": sales["InvoiceDate"].isna(),
        "missing_customer_id": sales["CustomerKey"].isna(),
        "invalid_quantity": sales["Quantity"].isna(),
        "non_positive_quantity": sales["Quantity"] <= 0,
        "non_positive_unit_price": sales["UnitPriceMinor"].fillna(0) <= 0,
        "non_product_stock_code": sales["StockCode"].isin(NON_PRODUCT_CODES),
    }

    keep = pd.Series(True, index=sales.index)
    for reason, mask in masks.items():
        count = int((keep & mask).sum())
        rejected[reason] = count
        keep &= ~mask

    cleaned = sales[keep].copy()
    cleaned = cleaned.assign(
        Description=clean_text(cleaned["Description"]).str.upper(),
        Quantity=cleaned["Quantity"].astype(int),
        InvoiceDate=cleaned["InvoiceDate"].dt.strftime("%Y-%m-%d %H:%M"),
        CustomerID=cleaned["CustomerKey"],
        UnitPrice=cleaned["UnitPriceMinor"].map(lambda p: f"{p / 100:.2f}"),
    )

    stats["output_rows"] = len(cleaned)
    stats["rows_removed"] = stats["input_rows"] - stats["output_rows"]
    report = {
        "cleaning_policy": {
            "version": "2026-10-09",
            "cancellation_matching": (
                "A sale is removed only when one prior line uniquely matches "
                "customer, stock code, quantity, unit price and chronology. "
                "Ambiguous or unmatched cancellations are reported, not inferred."
            ),
            "product_identity": "StockCode is the stable identifier; Description is a display label.",
            "money": "UnitPrice is normalised to two decimals. MapReduce converts it to integer minor units.",
        },
        "counts": dict(stats),
        "rejected_rows_by_reason": dict(rejected),
    }
    return cleaned[COLUMNS].sort_values(COLUMNS, kind="stable"), report


def write_report(report, path=DEFAULT_REPORT):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, sort_keys=True)
        f.write("\n")


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_INPUT
    dst = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_OUTPUT

    if not os.path.exists(src):
        sys.exit(f"Input not found: {src}\nRun scripts/download_data.sh first.")

    print(f"Reading {src} (this can take a minute)...")
    raw = pd.read_excel(src, dtype={"InvoiceNo": str, "StockCode": str})
    df, report = clean(raw)

    os.makedirs(os.path.dirname(dst), exist_ok=True)
    df.to_csv(dst, sep="\t", header=False, index=False)

    os.makedirs(os.path.dirname(SAMPLE_OUTPUT), exist_ok=True)
    df.sample(n=min(5000, len(df)), random_state=42).to_csv(
        SAMPLE_OUTPUT, sep="\t", header=False, index=False)
    write_report(report)

    print("\nCleaning summary")
    print("-" * 40)
    for key, value in report["counts"].items():
        print(f"{key:<32}{value:>10,}")
    print("\nRejected rows by reason")
    for key, value in report["rejected_rows_by_reason"].items():
        print(f"{key:<32}{value:>10,}")
    print(f"\nWrote {dst}")
    print(f"Wrote {SAMPLE_OUTPUT}")
    print(f"Wrote {DEFAULT_REPORT}")


if __name__ == "__main__":
    main()
