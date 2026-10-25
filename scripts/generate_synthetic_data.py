#!/usr/bin/env python3
"""
Generate a source-informed synthetic retail benchmark dataset.

Input:
  An explicitly supplied cleaned 8-column TSV source (required)
  Eight tab-separated fields, no header.

Output:
  data/synthetic/retail_5gb/part-00000.tsv, ...
  data/synthetic/retail_5gb/manifest.json

The output is synthetic, derived from resampled source invoice groups. It is
for scalability benchmarking, not a replacement for the real UCI dataset.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

SCHEMA = [
    "InvoiceNo", "StockCode", "Description", "Quantity",
    "InvoiceDate", "UnitPrice", "CustomerID", "Country",
]
GENERATOR_VERSION = "1.1.0"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def move_year(value: datetime, years: int) -> datetime:
    """Shift a timestamp by whole years, mapping leap day to Feb 28 if needed."""
    try:
        return value.replace(year=value.year + years)
    except ValueError:
        return value.replace(year=value.year + years, day=28)


def total_variation_distance(a: Counter, b: Counter) -> float:
    """Total-variation distance between two empirical categorical distributions."""
    total_a, total_b = sum(a.values()), sum(b.values())
    if not total_a or not total_b:
        return 0.0
    keys = set(a) | set(b)
    return 0.5 * sum(
        abs(a[k] / total_a - b[k] / total_b) for k in keys
    )


def read_source(path: Path):
    groups = defaultdict(list)
    source_counts = {
        "country": Counter(),
        "product": Counter(),
        "month_of_year": Counter(),
        "quantity": Counter(),
        "unit_price": Counter(),
        "customer": Counter(),
    }
    source_rows = 0

    print(f"Reading and validating source: {path}", flush=True)
    with path.open("r", encoding="utf-8", newline="") as handle:
        for line_number, line in enumerate(handle, start=1):
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) != 8:
                raise ValueError(
                    f"Expected 8 TSV fields at line {line_number}; got {len(fields)}"
                )
            try:
                quantity = int(fields[3])
                timestamp = datetime.strptime(fields[4], "%Y-%m-%d %H:%M")
                price_cents = round(float(fields[5]) * 100)
            except ValueError as exc:
                raise ValueError(
                    f"Invalid quantity/date/price at line {line_number}: {exc}"
                ) from exc
            if quantity <= 0 or price_cents <= 0:
                raise ValueError(
                    f"Expected positive quantity and price at source line {line_number}"
                )
            if not fields[0] or not fields[1] or not fields[2] or not fields[6] or not fields[7]:
                raise ValueError(f"Missing required field at source line {line_number}")

            # Store the parsed timestamp alongside the source fields to avoid
            # repeatedly parsing dates while writing several GB of output.
            groups[fields[0]].append((fields, timestamp))
            source_counts["country"][fields[7]] += 1
            source_counts["product"][fields[1]] += 1
            source_counts["month_of_year"][timestamp.strftime("%m")] += 1
            source_counts["quantity"][str(quantity)] += 1
            source_counts["unit_price"][f"{price_cents}"] += 1
            source_counts["customer"][fields[6]] += 1
            source_rows += 1

    if not groups:
        raise ValueError("Source dataset is empty.")

    return groups, source_counts, source_rows


def main():
    parser = argparse.ArgumentParser(
        description="Create a source-informed synthetic retail TSV for Hadoop benchmarks."
    )
    parser.add_argument(
        "--source", type=Path, required=True,
        help="Explicit path to a cleaned 8-column TSV source; no legacy path is assumed.",
    )
    parser.add_argument(
        "--output", type=Path,
        default=Path("data/synthetic/retail_5gb"),
        help="New output directory; must not already contain files.",
    )
    parser.add_argument(
        "--target-bytes", type=int, default=5_000_000_000,
        help="Target uncompressed TSV bytes (default: 5,000,000,000 = 5 GB decimal).",
    )
    parser.add_argument(
        "--partition-bytes", type=int, default=250_000_000,
        help="Approximate size of each TSV partition (default: 250 MB).",
    )
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument(
        "--date-mode", choices=("preserve", "shift"), default="preserve",
        help="preserve (default): keep the original timestamps, so month-level results stay "
             "comparable to the real data. shift: move each invoice 1-8 whole years; this "
             "replicates the same seasonality 8 times and creates misleading trends/edge months.",
    )
    parser.add_argument(
        "--headroom-bytes", type=int, default=5_000_000_000,
        help="Minimum extra free space required beyond target size (default: 5 GB).",
    )
    args = parser.parse_args()

    if not args.source.is_file():
        sys.exit(f"Source dataset not found: {args.source}")
    if args.target_bytes <= 0 or args.partition_bytes <= 0:
        sys.exit("Target and partition sizes must be positive.")
    if args.headroom_bytes < 0:
        sys.exit("Headroom must not be negative.")
    if args.output.exists() and any(args.output.iterdir()):
        sys.exit(
            f"Output directory is not empty: {args.output}\n"
            "Refusing to overwrite data. Choose a new output directory or inspect it first."
        )

    free_bytes = shutil.disk_usage(args.source.resolve().parent).free
    required = args.target_bytes + args.headroom_bytes
    if free_bytes < required:
        sys.exit(
            f"Insufficient free disk space: {free_bytes / 1e9:.2f} GB available; "
            f"need at least {required / 1e9:.2f} GB for the target plus headroom. "
            "Free space or choose a smaller --target-bytes."
        )

    groups, source_counts, source_rows = read_source(args.source)
    invoice_ids = list(groups.keys())
    rng = random.Random(args.seed)

    # Stable one-to-one mapping: source customers retain their repeat-purchase
    # patterns, but generated IDs do not collide with the original customer IDs.
    source_customer_ids = sorted({
        row[0][6] for rows in groups.values() for row in rows
    })
    customer_map = {
        customer_id: str(2_000_000_000 + index)
        for index, customer_id in enumerate(source_customer_ids)
    }

    args.output.mkdir(parents=True, exist_ok=True)
    generated_counts = {
        "country": Counter(),
        "product": Counter(),
        "month_of_year": Counter(),
        "quantity": Counter(),
        "unit_price": Counter(),
        "customer": Counter(),
    }

    total_bytes = 0
    total_rows = 0
    generated_invoices = 0
    part_index = 0
    part_bytes = 0
    part_paths = []
    part_handle = None
    perturbed_quantity_rows = 0
    perturbed_price_rows = 0
    year_shift_counts = Counter()

    def open_part(index):
        path = args.output / f"part-{index:05d}.tsv"
        return path, path.open("w", encoding="utf-8", newline="", buffering=1024 * 1024)

    try:
        part_path, part_handle = open_part(part_index)
        part_paths.append(part_path)

        print(
            f"Generating approximately {args.target_bytes / 1e9:.3f} GB "
            f"from {source_rows:,} source rows and {len(invoice_ids):,} invoice groups...",
            flush=True,
        )

        while total_bytes < args.target_bytes:
            # Invoice-group bootstrap preserves within-invoice product baskets.
            source_invoice = rng.choice(invoice_ids)
            template = groups[source_invoice]
            generated_invoices += 1

            new_invoice_id = f"S{generated_invoices:010d}"
            year_shift = rng.randint(1, 8) if args.date_mode == "shift" else 0
            year_shift_counts[str(year_shift)] += 1
            new_customer_id = customer_map[template[0][0][6]]

            # Estimate the encoded size of this invoice before writing so that
            # partition boundaries occur between invoices, never inside one.
            rendered = []
            invoice_bytes = 0
            for original, timestamp in template:
                row = original.copy()
                row[0] = new_invoice_id
                shifted = move_year(timestamp, year_shift)
                row[4] = shifted.strftime("%Y-%m-%d %H:%M")
                row[6] = new_customer_id

                # Small, explicitly bounded perturbations create some novel
                # values while retaining the source's dominant distributions.
                # Most lines are unchanged in quantity and unit price.
                quantity = int(row[3])
                if rng.random() < 0.03:
                    delta = max(1, round(abs(quantity) * rng.uniform(0.01, 0.04)))
                    quantity = max(1, quantity + rng.choice((-delta, delta)))
                    row[3] = str(quantity)
                    perturbed_quantity_rows += 1

                price_cents = max(1, round(float(row[5]) * 100))
                if rng.random() < 0.03:
                    factor = rng.uniform(0.99, 1.01)
                    price_cents = max(1, round(price_cents * factor))
                    row[5] = f"{price_cents / 100:.2f}"
                    perturbed_price_rows += 1

                output_line = "\t".join(row) + "\n"
                encoded_bytes = len(output_line.encode("utf-8"))
                rendered.append((output_line, row, shifted, quantity, price_cents, encoded_bytes))
                invoice_bytes += encoded_bytes

            if (
                part_bytes > 0
                and part_bytes + invoice_bytes > args.partition_bytes
            ):
                part_handle.close()
                part_index += 1
                part_path, part_handle = open_part(part_index)
                part_paths.append(part_path)
                part_bytes = 0

            for output_line, row, shifted, quantity, price_cents, encoded_bytes in rendered:
                part_handle.write(output_line)
                part_bytes += encoded_bytes
                total_bytes += encoded_bytes
                total_rows += 1

                generated_counts["country"][row[7]] += 1
                generated_counts["product"][row[1]] += 1
                generated_counts["month_of_year"][shifted.strftime("%m")] += 1
                generated_counts["quantity"][str(quantity)] += 1
                generated_counts["unit_price"][str(price_cents)] += 1
                generated_counts["customer"][row[6]] += 1

            if generated_invoices % 100_000 == 0:
                print(
                    f"  invoices={generated_invoices:,}; rows={total_rows:,}; "
                    f"size={total_bytes / 1e9:.2f} GB",
                    flush=True,
                )

    except KeyboardInterrupt:
        print("\nInterrupted. Partial output will be left in place; do not benchmark it.", file=sys.stderr)
        raise
    finally:
        if part_handle is not None and not part_handle.closed:
            part_handle.close()

    # Delete any empty partition, if one was created.
    for path in list(part_paths):
        if path.exists() and path.stat().st_size == 0:
            path.unlink()
    part_paths = sorted(args.output.glob("part-*.tsv"))

    manifest = {
        "dataset_name": "Retail Sales Analytics Engine - Synthetic Benchmark Extension",
        "dataset_type": "synthetic_source_informed_benchmark",
        "synthetic_data_warning": (
            "Generated by resampling complete invoice groups from the cleaned UCI Online Retail "
            "dataset. It is not independent real-world data. Keep these results separate from "
            "the original dataset's business findings."
        ),
        "generator_version": GENERATOR_VERSION,
        "source_file": str(args.source),
        "source_sha256": sha256_file(args.source),
        "schema": SCHEMA,
        "header": False,
        "encoding": "UTF-8",
        "delimiter": "TAB",
        "seed": args.seed,
        "target_bytes": args.target_bytes,
        "actual_bytes": sum(path.stat().st_size for path in part_paths),
        "actual_size_decimal_gb": round(sum(path.stat().st_size for path in part_paths) / 1e9, 6),
        "source_rows": source_rows,
        "source_invoice_groups": len(groups),
        "generated_rows": total_rows,
        "generated_invoice_groups": generated_invoices,
        "partition_count": len(part_paths),
        "partition_files": [path.name for path in part_paths],
        "date_mode": args.date_mode,
        "year_shift_years": ("random integer 1..8, constant within each generated invoice"
                             if args.date_mode == "shift" else "none (original timestamps preserved)"),
        "quantity_perturbation_rate": 0.03,
        "unit_price_perturbation_rate": 0.03,
        "quantity_perturbed_rows": perturbed_quantity_rows,
        "unit_price_perturbed_rows": perturbed_price_rows,
        "source_to_generated_distribution_total_variation_distance": {
            name: round(total_variation_distance(source_counts[name], generated_counts[name]), 6)
            for name in ("country", "product", "month_of_year")
        },
        "source_unique_countries": len(source_counts["country"]),
        "generated_unique_countries": len(generated_counts["country"]),
        "source_unique_products": len(source_counts["product"]),
        "generated_unique_products": len(generated_counts["product"]),
        "source_unique_customers": len(source_counts["customer"]),
        "generated_unique_customers": len(generated_counts["customer"]),
        "generation_method": [
            "Uniform bootstrap over complete source invoice groups.",
            "New unique synthetic invoice ID for every generated invoice.",
            "Stable one-to-one synthetic customer ID mapping based on source customer IDs.",
            ("Whole-year date shift of 1 to 8 years, preserving month and day where possible."
             if args.date_mode == "shift" else "Original invoice timestamps preserved (no date shift)."),
            "Quantity perturbation on approximately 3% of lines, bounded to a small relative change.",
            "Unit price perturbation on approximately 3% of lines, bounded to +/-1% and rounded to cents.",
            "TSV partitions split only between invoice groups; no header row.",
        ],
        "year_shift_invoice_counts": dict(year_shift_counts),
        "validation": {
            "all_source_rows_have_8_fields": True,
            "all_source_quantities_and_prices_positive": True,
            "output_schema": "8 fields, no header",
            "partition_boundaries_preserve_invoice_groups": True,
            "distribution_distance_note": (
                "Country, product and month-of-year total-variation distances compare empirical "
                "source and generated row distributions; values near zero indicate closer alignment."
            ),
        },
    }

    manifest_path = args.output / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print("\nGeneration completed.")
    print(f"Output directory: {args.output}")
    print(f"Data partitions:  {len(part_paths)}")
    print(f"Generated rows:   {total_rows:,}")
    print(f"Generated invoices: {generated_invoices:,}")
    print(f"Data size:        {manifest['actual_bytes']:,} bytes")
    print(f"Data size:        {manifest['actual_size_decimal_gb']:.3f} GB (decimal)")
    print(f"Manifest:         {manifest_path}")
    print("Synthetic benchmark data only; do not mix its totals with original UCI results.")


if __name__ == "__main__":
    main()
