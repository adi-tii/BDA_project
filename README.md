# Retail Sales Analytics Engine

Batch retail analytics for the UCI Online Retail dataset using Python data
cleaning, Hadoop Streaming compatible MapReduce jobs, independent verification,
charts, summary tables and a FastAPI results API.

The product answers four questions:

- Which products generate the most revenue?
- Which countries contribute the most revenue?
- Which products sell the most units?
- How does monthly revenue change over time?

The dataset contains quantities and unit prices, not product costs, so this
project reports revenue and volume. It does not claim profitability.

## Pipeline

```
Online Retail.xlsx
  -> scripts/clean_data.py
  -> cleaned TSV
  -> MapReduce jobs
  -> scripts/verify_results.py
  -> scripts/visualize.py
  -> results/output, results/summary, results/graphs
```

The four MapReduce jobs live in `mapreduce/`:

| Job | Key | Value |
| --- | --- | --- |
| `sales_by_product` | `StockCode|Description` | revenue in integer minor units |
| `sales_by_country` | country | revenue in integer minor units |
| `top_selling_products` | `StockCode|Description` | units sold |
| `monthly_sales` | `YYYY-MM` | revenue in integer minor units |

Revenue is stored and aggregated as integer minor units. Pounds are formatted
only in reports, charts and API responses.

## Cleaning Policy

`scripts/clean_data.py` classifies rows before final filtering and writes
`results/data_quality_report.json`.

Cancellation handling is conservative because the source data does not provide a
direct cancellation-to-sale link. A sale is removed only when exactly one prior
sale matches customer, stock code, quantity, unit price and chronology.
Ambiguous and unmatched cancellations are reported instead of guessed.

Products are grouped by `StockCode`; `Description` is retained as a display
label. Records with missing customer IDs are rejected so cancellation matching
and customer-linked sales are explicit.

Current full-clean counts:

| Metric | Count |
| --- | ---: |
| Input rows | 541,909 |
| Duplicate records | 5,268 |
| Matched cancellations | 2,205 |
| Ambiguous cancellations | 565 |
| Unmatched cancellations | 6,102 |
| Missing customer IDs rejected | 133,204 |
| Missing descriptions rejected | 1,454 |
| Output rows | 388,977 |

## Current Results

The checked-in results were regenerated from
`data/cleaned/online_retail_clean.tsv` and verified exactly at the integer-unit
level.

- Total revenue: £8,379,389.95
- Products: 3,871
- Countries: 37
- Top product by revenue: Regency Cakestand 3 Tier, £140,649.25
- Top product by units: World War 2 Gliders Asstd Designs, 54,175 units
- Top country: United Kingdom, 82.3% of revenue
- Best month: 2011-11, £1,127,254.48

See:

- `results/summary/executive_summary.md`
- `results/summary/*.csv`
- `results/graphs/*.png`
- `results/run_manifest.json`
- `results/summary/benchmark.csv`

## Setup

Tested with:

- Python 3.12.3
- pandas 3.0.6
- openpyxl 3.1.5
- matplotlib 3.11.2
- FastAPI 0.143.0
- Hadoop Streaming compatible Hadoop 3.x setup for the Hadoop run

Install dependencies:

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
pip install -r backend/requirements.txt
```

Download and clean the dataset:

```bash
./scripts/download_data.sh
.venv/bin/python scripts/clean_data.py
```

Run the full local pipeline:

```bash
./run_pipeline.sh local
```

Run on Hadoop:

```bash
./scripts/hadoop_start.sh
./run_pipeline.sh hadoop
./scripts/hadoop_stop.sh
```

`run_pipeline.sh` writes MapReduce output to a temporary run directory, verifies
the output, and publishes it only after verification passes.

## Verification And Tests

Verify current output against an independent pandas calculation:

```bash
.venv/bin/python scripts/verify_results.py data/cleaned/online_retail_clean.tsv
```

Run tests:

```bash
.venv/bin/python -m unittest discover tests
.venv/bin/python -m unittest discover -s backend/tests -t .
```

Coverage includes cleaning/cancellation reconciliation, exact integer MapReduce
aggregation, combiner equivalence, empty/malformed rows, API CORS behavior,
disabled pipeline execution, malformed output files and subprocess cleanup.

## Benchmarking

Run a repeatable local benchmark without overwriting published results:

```bash
.venv/bin/python scripts/benchmark.py data/sample/online_retail_sample.tsv --label sample-current
```

The script records input identity, row count, file size, duration, output key
counts, environment and verification status in `results/summary/benchmark.csv`.

Do not treat a single-node Hadoop run as proof that Hadoop is faster for this
dataset. It is a MapReduce scalability demonstration unless measured on a
multi-node workload.

## API

Start the API:

```bash
RETAIL_ENABLE_PIPELINE=0 .venv/bin/uvicorn backend.main:app --reload --port 8000
```

Endpoints:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | result status: missing, stale, running or verified |
| GET | `/api/summary` | headline metrics |
| GET | `/api/products/revenue?top=10&search=` | products by revenue |
| GET | `/api/products/quantity?top=10&search=` | products by units |
| GET | `/api/countries?top=50` | revenue by country |
| GET | `/api/monthly` | revenue by month |
| GET | `/api/graphs` | generated chart URLs |
| POST | `/api/pipeline/run?mode=local|hadoop` | disabled unless `RETAIL_ENABLE_PIPELINE=1` |
| GET | `/api/pipeline/status` | background run status and result state |

CORS defaults to localhost development origins. Configure trusted origins with:

```bash
RETAIL_CORS_ORIGINS=http://localhost:3000,https://your-domain.example
```

## Dataset Citation

Chen, D. (2015). Online Retail [Dataset]. UCI Machine Learning Repository.
https://doi.org/10.24432/C5BW33
