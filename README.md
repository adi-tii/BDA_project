# Retail Sales Analytics Engine

**A batch analytics pipeline for retail transactions, powered by Python, Hadoop Streaming, MapReduce, pandas, Matplotlib and FastAPI.**

The project transforms the UCI Online Retail dataset into verified product, country, quantity and monthly-revenue insights. It includes a reproducible cleaning workflow, four MapReduce jobs, an independent pandas verification step, report-ready charts and CSV summaries, a benchmark runner, and a REST API for serving results.

<p align="center">
  <img src="results/real/graphs/1_sales_by_product.png" alt="Top products ranked by revenue" width="49%" />
  <img src="results/real/graphs/2_sales_by_country.png" alt="Countries ranked by revenue" width="49%" />
</p>
<p align="center">
  <img src="results/real/graphs/3_top_selling_products.png" alt="Top products ranked by units sold" width="49%" />
  <img src="results/real/graphs/4_monthly_sales.png" alt="Monthly revenue trend" width="49%" />
</p>

## Project at a glance

| Metric | Verified result |
| --- | ---: |
| Original dataset rows | 541,909 |
| Rows in cleaned dataset | 388,977 |
| Total revenue | **£8,379,389.95** |
| Products analysed | 3,871 |
| Countries represented | 37 |
| Highest-revenue product | Regency Cakestand 3 Tier — **£140,649.25** |
| Highest-volume product | World War 2 Gliders Asstd Designs — **54,175 units** |
| Highest-revenue country | United Kingdom — **82.34%** of revenue |
| Peak month | November 2011 — **£1,127,254.48** |
| Independent verification | Exact integer-unit aggregation checks |

The analysis focuses on four practical business questions:

- Which products generate the most revenue?
- Which countries contribute the most revenue?
- Which products sell the most units?
- How does revenue change from month to month?

## End-to-end workflow

```text
                 UCI Online Retail dataset
                       Online Retail.xlsx
                              │
                              ▼
                    scripts/clean_data.py
              Cleaning, validation and reconciliation
                              │
                              ▼
                  Cleaned tab-separated dataset
                              │
                 ┌────────────┴────────────┐
                 │                         │
                 ▼                         ▼
          Local execution             Hadoop / HDFS
          run_local.sh               Hadoop Streaming
                 │                         │
                 └────────────┬────────────┘
                              ▼
                   Four MapReduce jobs
          ┌───────────────────┼───────────────────┐
          │                   │                   │
          ▼                   ▼                   ▼
     Product revenue     Country revenue     Product quantity
          │                   │                   │
          └───────────────────┼───────────────────┘
                              ▼
                       Monthly revenue
                              │
                              ▼
                  scripts/verify_results.py
                    Independent pandas check
                              │
                              ▼
                    scripts/visualize.py
                              │
               ┌──────────────┴──────────────┐
               ▼                             ▼
         Charts and CSVs                FastAPI results API
```

The `run_pipeline.sh` entry point orchestrates cleaning, execution, verification and publication. MapReduce output is staged in a temporary directory and published to `results/<dataset>/output/` after verification succeeds. The visualisation step then refreshes the charts and summary tables.

## MapReduce jobs

All four jobs use Python mapper and reducer scripts compatible with Hadoop Streaming. Revenue is converted to integer pence before aggregation, keeping totals exact throughout the pipeline. Product identity uses `StockCode`, while `Description` supplies the readable display label.

| # | Job | Mapper key | Aggregated value | Output |
| ---: | --- | --- | --- | --- |
| 1 | `sales_by_product` | `StockCode\|Description` | Revenue in pence | Products ranked by revenue |
| 2 | `sales_by_country` | Country | Revenue in pence | Countries ranked by revenue |
| 3 | `top_selling_products` | `StockCode\|Description` | Units sold | Products ranked by quantity |
| 4 | `monthly_sales` | `YYYY-MM` | Revenue in pence | Monthly revenue time series |

### How a MapReduce job works

1. **Mapper:** reads each cleaned transaction and emits a key/value pair for the selected analysis.
2. **Combiner:** aggregates mapper values locally using the same sum operation as the reducer, reducing intermediate data sent through the shuffle.
3. **Shuffle and sort:** groups records by key so each reducer receives all values for a key together.
4. **Reducer:** sums the grouped values and writes one aggregate per key.
5. **Verification:** independently recomputes each aggregate with pandas and compares keys and integer totals.

For example, a country-revenue job transforms a transaction into a country key and its line revenue in pence:

```text
Cleaned transaction
  Quantity = 24, UnitPrice = £3.75, Country = France

Mapper
  France    9000

Shuffle / sort
  France    [9000, 2950, ...]

Combiner / reducer
  France    <sum of line revenue in pence>

Report / API
  France    £<aggregated revenue>
```

The same MapReduce pattern is reused across the four questions, with each job changing its key and aggregated value.

## Data cleaning and quality report

`scripts/clean_data.py` prepares the Excel dataset for reliable aggregation and writes a machine-readable report to `results/real/data_quality_report.json`. The cleaned TSV has eight fields: invoice number, stock code, description, quantity, invoice date, unit price, customer ID and country.

### Cleaning policy

- Normalises text fields and parses transaction dates and numeric fields.
- Converts unit prices to integer minor units for precise revenue calculations.
- Uses `StockCode` as the stable product identifier and keeps `Description` as the display label.
- Reconciles a cancellation to a prior sale only when customer, stock code, quantity, unit price and chronology identify one unique match.
- Reports ambiguous and unmatched cancellations for inspection.
- Excludes records with missing customer IDs to support customer-linked reconciliation.
- Filters missing descriptions, non-product stock codes and non-positive unit prices.
- Removes duplicate records and writes a sorted, tab-separated cleaned dataset.

### Full-dataset quality summary

| Metric | Count |
| --- | ---: |
| Input rows | 541,909 |
| Output rows | 388,977 |
| Rows removed during cleaning | 152,932 |
| Duplicate records identified | 5,268 |
| Cancellation rows classified | 9,251 |
| Matched cancellations | 2,205 |
| Ambiguous cancellations | 565 |
| Unmatched cancellations | 6,102 |
| Rows rejected for missing customer ID | 133,204 |
| Rows rejected for missing description | 1,454 |
| Non-product stock-code rows rejected | 1,506 |
| Rows rejected for non-positive unit price | 44 |

The complete breakdown, including cancellation-related counts, is available in [`results/real/data_quality_report.json`](results/real/data_quality_report.json).

## Results and business insights

### 1. Products generating the most revenue

![Top products by revenue](results/real/graphs/1_sales_by_product.png)

| Rank | Product | Revenue |
| ---: | --- | ---: |
| 1 | Regency Cakestand 3 Tier | £140,649.25 |
| 2 | White Hanging Heart T-Light Holder | £94,065.80 |
| 3 | Jumbo Bag Red Retrospot | £84,361.96 |
| 4 | Party Bunting | £68,261.33 |
| 5 | Assorted Colour Bird Ornament | £56,391.06 |

The Regency Cakestand 3 Tier leads the product revenue ranking. The full ranked list is available in [`top_products_by_revenue.csv`](results/real/summary/top_products_by_revenue.csv).

### 2. Countries contributing the most revenue

![Revenue by country](results/real/graphs/2_sales_by_country.png)

| Rank | Country | Revenue | Revenue share |
| ---: | --- | ---: | ---: |
| 1 | United Kingdom | £6,899,784.62 | 82.34% |
| 2 | Netherlands | £283,839.54 | 3.39% |
| 3 | EIRE | £252,625.87 | 3.01% |
| 4 | Germany | £204,045.23 | 2.44% |
| 5 | France | £182,249.43 | 2.17% |

The United Kingdom is the largest market in the cleaned transaction data. Country-level totals and revenue shares are available in [`revenue_by_country.csv`](results/real/summary/revenue_by_country.csv).

### 3. Products selling the most units

![Top products by units sold](results/real/graphs/3_top_selling_products.png)

| Rank | Product | Units sold |
| ---: | --- | ---: |
| 1 | World War 2 Gliders Asstd Designs | 54,175 |
| 2 | Jumbo Bag Red Retrospot | 45,697 |
| 3 | Assorted Colour Bird Ornament | 35,250 |
| 4 | White Hanging Heart T-Light Holder | 34,232 |
| 5 | Pack of 72 Retrospot Cake Cases | 33,574 |

Revenue and unit volume reveal complementary product trends: the product with the highest revenue differs from the product with the highest quantity sold. The full ranking is in [`top_products_by_quantity.csv`](results/real/summary/top_products_by_quantity.csv).

### 4. Monthly revenue trend

![Monthly revenue trend](results/real/graphs/4_monthly_sales.png)

| Month | Revenue | Month-over-month change |
| --- | ---: | ---: |
| September 2011 | £929,756.40 | +47.02% |
| October 2011 | £977,769.74 | +5.16% |
| November 2011 | **£1,127,254.48** | +15.29% |
| December 2011 | £343,186.26 | -69.56% |

November 2011 is the strongest month in the cleaned dataset. December's records cover the first nine days of the month, so the monthly comparison should be read in that context. The full 13-month series is in [`monthly_revenue.csv`](results/real/summary/monthly_revenue.csv).

For a concise report, see [`executive_summary.md`](results/real/summary/executive_summary.md).

## Hadoop execution evidence

The project includes a single-node Hadoop configuration and screenshots showing the HDFS NameNode, HDFS file browser, YARN applications and MapReduce job history. The screenshots provide a visual reference for the Hadoop execution workflow.

<p align="center"><strong>HDFS NameNode overview · HDFS file browser</strong></p>
<p align="center">
  <img src="results/real/hadoop_screenshots/1_hdfs_namenode_overview.png" alt="HDFS NameNode overview" width="49%" />
  <img src="results/real/hadoop_screenshots/2_hdfs_file_browser.png" alt="HDFS file browser" width="49%" />
</p>
<p align="center"><strong>YARN applications · MapReduce job history</strong></p>
<p align="center">
  <img src="results/real/hadoop_screenshots/3_yarn_applications.png" alt="YARN applications view" width="49%" />
  <img src="results/real/hadoop_screenshots/4_job_history.png" alt="MapReduce job history" width="49%" />
</p>

The Hadoop run log is available at [`results/real/hadoop_run_log.txt`](results/real/hadoop_run_log.txt). A single-node setup is useful for demonstrating HDFS, YARN and Streaming execution; the benchmark script supports repeatable measurements for comparing execution environments.

## Project structure

```text
BDA_project/
├── backend/
│   ├── main.py                       FastAPI application and result endpoints
│   ├── requirements.txt              API dependencies
│   └── tests/test_api.py              API tests
├── data/
│   └── sample/online_retail_sample.tsv  5,000-row cleaned sample
├── hadoop/conf/                       Single-node Hadoop configuration
├── mapreduce/
│   ├── sales_by_product/              Product-revenue mapper and reducer
│   ├── sales_by_country/              Country-revenue mapper and reducer
│   ├── top_selling_products/           Quantity mapper and reducer
│   └── monthly_sales/                 Monthly-revenue mapper and reducer
├── results/
│   ├── output/<job>/part-00000        MapReduce aggregates
│   ├── summary/*.csv                  Ranked and time-series tables
│   ├── summary/executive_summary.md   Business summary
│   ├── summary/benchmark.csv          Benchmark records
│   ├── graphs/*.png                   Four generated charts
│   ├── hadoop_screenshots/             Hadoop UI screenshots
│   ├── data_quality_report.json       Cleaning statistics and policy
│   ├── hadoop_run_log.txt              Recorded Hadoop job log
│   └── run_manifest.json               Input identity and run metadata
├── scripts/
│   ├── download_data.sh                Downloads the UCI dataset
│   ├── clean_data.py                   Cleans and reconciles records
│   ├── verify_results.py               Independent pandas verification
│   ├── visualize.py                    Charts and summary CSVs
│   ├── benchmark.py                    Repeatable local benchmark
│   ├── hadoop_start.sh                 Starts Hadoop services
│   ├── hadoop_stop.sh                  Stops Hadoop services
│   └── hadoop_env.sh                   Hadoop environment setup
├── tests/
│   ├── test_clean_data.py              Cleaning and reconciliation tests
│   └── test_mapreduce.py               Mapper/reducer tests
├── run_pipeline.sh                     End-to-end pipeline entry point
├── run_local.sh                        Local MapReduce simulation
└── run_hadoop.sh                       Hadoop Streaming execution
```

The raw Excel file and full cleaned TSV are downloaded/generated locally by the pipeline. The 5,000-row sample is included for quick experiments.

## Setup

### Requirements

- Python 3.12 recommended (the current full pipeline was run with Python 3.12.3).
- Dependencies pinned in `requirements.txt` and `backend/requirements.txt`.
- For Hadoop mode: Hadoop 3.x, Java 17 and a configured HDFS/YARN environment. The supplied configuration supports a single-node setup.

### 1. Create the Python environment

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pip install -r backend/requirements.txt
```

### 2. Download and clean the dataset

```bash
chmod +x run_pipeline.sh run_local.sh run_hadoop.sh scripts/*.sh
./scripts/download_data.sh
.venv/bin/python scripts/clean_data.py
```

The download script retrieves the official UCI archive and extracts `Online Retail.xlsx` into `data/raw/`.

### 3. Run the full local pipeline

```bash
./run_pipeline.sh local
```

This runs data cleaning, all four MapReduce jobs, independent verification, chart generation and summary-table generation. Local execution uses Unix `sort` for the shuffle-and-sort stage while invoking the same mapper and reducer scripts used by Hadoop Streaming.

### 4. Run on Hadoop

Configure Hadoop and Java for your machine. The project includes configuration files in `hadoop/conf/` and environment setup in `scripts/hadoop_env.sh`.

```bash
./scripts/hadoop_start.sh
./run_pipeline.sh hadoop
./scripts/hadoop_stop.sh
```

The Hadoop runner uploads the cleaned TSV to HDFS, submits the four Streaming jobs, and retrieves their output into the project results directory. The default reducer count is one; set `NUM_REDUCERS` to change it.

### 5. Run the sample quickly

```bash
.venv/bin/python scripts/benchmark.py data/sample/online_retail_sample.tsv --label sample-current
```

The sample contains 5,000 cleaned rows. The benchmark records input identity, row count, file size, duration, output-key counts, runtime environment and verification status in `results/real/summary/benchmark.csv`.

### 6. Optional: 5 GB synthetic scalability benchmark

The real dataset is small (about 390k rows). To exercise Hadoop at scale the repo can generate a 5 GB synthetic dataset by resampling whole invoices from the cleaned data. **It is a scalability benchmark, not business data**: its totals are a scaled-up copy of the real results, so findings always come from the real dataset.

```bash
python3 scripts/generate_synthetic_data.py --source data/cleaned/online_retail_clean.tsv \
  --output data/synthetic/retail_5gb          # original timestamps preserved by default
./run_pipeline.sh hadoop --dataset synthetic
```

Each dataset publishes into its own folder (`results/real/`, `results/synthetic/`) with its own manifest, charts and tables. The API and dashboard serve both (`?dataset=real|synthetic`) and label the synthetic one everywhere. `--date-mode shift` (the v1.0 behaviour) spreads invoices over 8 years; it repeats the same seasonality 8 times and creates fake trends and edge months, so month-level results from such data are marked as artifacts.

Upgrading from the older flat `results/` layout: `python3 scripts/migrate_results_layout.py`.

## Verification and tests

### Independently verify the published results

```bash
.venv/bin/python scripts/verify_results.py data/cleaned/online_retail_clean.tsv
```

The verifier uses pandas `groupby` aggregations to recalculate product revenue, country revenue, product quantity and monthly revenue. It compares every output key and total using integer units, and checks that revenue totals agree across the product, country and monthly aggregations.

### Run the test suites

```bash
.venv/bin/python -m unittest discover tests
.venv/bin/python -m unittest discover -s backend/tests -t .
```

The tests cover data cleaning and cancellation reconciliation, mapper/reducer aggregation, combiner equivalence, empty and malformed rows, API behavior, CORS configuration, pipeline execution controls, malformed result files and subprocess cleanup.

## Benchmarking

Run a labelled benchmark against the included sample or another cleaned TSV:

```bash
.venv/bin/python scripts/benchmark.py data/sample/online_retail_sample.tsv --label sample-current
```

Each benchmark entry records the input SHA-256, number of records, input size, execution duration, verification duration, output key counts, Python version, platform, reducer count and verification status. Repeat runs with the same input and label conventions to compare changes in the pipeline or runtime environment.

## FastAPI results API

The API serves the verified result files as JSON and exposes the generated charts under `/graphs/`.

### Start the API

```bash
RETAIL_ENABLE_PIPELINE=0 .venv/bin/uvicorn backend.main:app --reload --port 8000
```

Open the interactive API documentation at [http://localhost:8000/docs](http://localhost:8000/docs).

### Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | API health and result status |
| `GET` | `/api/summary` | Headline revenue, volume, product/country counts and leading rankings |
| `GET` | `/api/products/revenue?top=10&search=` | Products ranked by revenue, with optional search |
| `GET` | `/api/products/quantity?top=10&search=` | Products ranked by units sold, with optional search |
| `GET` | `/api/countries?top=50` | Countries ranked by revenue and share |
| `GET` | `/api/monthly` | Monthly revenue and month-over-month change |
| `GET` | `/api/graphs` | Generated chart names and URLs |
| `POST` | `/api/pipeline/run?mode=local` | Starts the pipeline in local mode when enabled |
| `POST` | `/api/pipeline/run?mode=hadoop` | Starts the pipeline in Hadoop mode when enabled |
| `GET` | `/api/pipeline/status` | Background run status, result state and recent logs |
| `GET` | `/api/data-quality` | Data-cleaning counts, rejection reasons and cleaning policy |

Example request:

```bash
curl "http://localhost:8000/api/products/revenue?top=2"
```

Example response:

```json
[
  {
    "rank": 1,
    "product": "Regency Cakestand 3 Tier",
    "product_raw": "22423|REGENCY CAKESTAND 3 TIER",
    "stock_code": "22423",
    "revenue": 140649.25,
    "share_pct": 1.68
  },
  {
    "rank": 2,
    "product": "White Hanging Heart T-light Holder",
    "product_raw": "85123A|WHITE HANGING HEART T-LIGHT HOLDER",
    "stock_code": "85123A",
    "revenue": 94065.8,
    "share_pct": 1.12
  }
]
```

Pipeline execution through the API is disabled by default. To enable it for a trusted development environment, start the server with `RETAIL_ENABLE_PIPELINE=1`. CORS origins can be configured as a comma-separated list:

```bash
RETAIL_CORS_ORIGINS=http://localhost:3000,http://localhost:5173
```

Set `RETAIL_RESULTS_DIR` to serve results from another results directory.

## Technology stack

- **Data processing:** Python, pandas, openpyxl
- **Distributed processing:** Hadoop, HDFS, YARN, Hadoop Streaming, MapReduce
- **Aggregation:** Python mappers, combiners and reducers
- **Verification:** independent pandas aggregation and exact integer-unit comparisons
- **Visualisation:** Matplotlib
- **API:** FastAPI, Uvicorn
- **Testing:** Python `unittest`, API tests
- **Reproducibility:** run manifest, SHA-256 input identity, data-quality report and benchmark records

## Dataset and citation

The project uses the [UCI Online Retail dataset](https://archive.ics.uci.edu/dataset/352/online+retail), containing 541,909 transaction records from a UK-based online retailer between December 2010 and December 2011. The source fields include invoice number, stock code, product description, quantity, invoice date, unit price, customer ID and country.

Chen, D. (2015). *Online Retail* [Dataset]. UCI Machine Learning Repository. https://doi.org/10.24432/C5BW33
