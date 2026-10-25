#!/usr/bin/env bash
# Dataset-aware pipeline: [clean] -> MapReduce -> independent verification -> publish -> charts -> manifest.
# Only verified results are published, into results/<dataset>/.
#
# Usage: ./run_pipeline.sh [hadoop|local] [--dataset real|synthetic] [--input PATH]
#   real       data/raw/Online Retail.xlsx -> data/cleaned/online_retail_clean.tsv  (default)
#   synthetic  data/synthetic/retail_5gb/  (generate it with scripts/generate_synthetic_data.py)
# Backward compatible: a bare second argument that is not an option is treated as --input.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

MODE="hadoop"; DATASET="real"; INPUT=""
if [[ $# -gt 0 && "$1" != --* ]]; then MODE="$1"; shift; fi
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dataset) DATASET="${2:?--dataset needs real|synthetic}"; shift 2 ;;
    --input)   INPUT="${2:?--input needs a path}"; shift 2 ;;
    --*) echo "Unknown option: $1" >&2; exit 1 ;;
    *) INPUT="$1"; shift ;;
  esac
done
case "$MODE" in hadoop|local) ;; *) echo "Unknown mode: $MODE (use hadoop or local)" >&2; exit 1 ;; esac
case "$DATASET" in
  real)      DEFAULT_INPUT="$ROOT/data/cleaned/online_retail_clean.tsv"; HDFS_BASE_DEFAULT="/retail_real" ;;
  synthetic) DEFAULT_INPUT="$ROOT/data/synthetic/retail_5gb";            HDFS_BASE_DEFAULT="/retail_synthetic" ;;
  *) echo "Unknown dataset: $DATASET (use real or synthetic)" >&2; exit 1 ;;
esac
INPUT="${INPUT:-$DEFAULT_INPUT}"

RESULTS_DIR="$ROOT/results/$DATASET"
mkdir -p "$RESULTS_DIR"
# Keep a copy of the console log (Hadoop progress-percentage lines filtered out).
exec > >(tee >(grep -v -E ' map [0-9]+% reduce [0-9]+%' > "$RESULTS_DIR/pipeline_run.log")) 2>&1

STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"; START_SECONDS="$(date +%s)"
TMP_OUTPUT="$RESULTS_DIR/output.tmp.$$"; PUBLISHED_OUTPUT="$RESULTS_DIR/output"
export RETAIL_INPUT_PATH="$INPUT" RETAIL_OUTPUT_DIR="$TMP_OUTPUT" RETAIL_RESULTS_DIR="$RESULTS_DIR"
export RETAIL_DATASET_ID="$DATASET" HDFS_BASE="${HDFS_BASE:-$HDFS_BASE_DEFAULT}"
cleanup() { rm -rf "$TMP_OUTPUT"; }
trap cleanup EXIT
mkdir -p "$TMP_OUTPUT"

echo "=== 1. Input ($DATASET): $INPUT ==="
if [[ "$DATASET" == "real" ]]; then
  RAW="$ROOT/data/raw/Online Retail.xlsx"
  if [[ -f "$RAW" ]]; then
    RETAIL_REPORT_PATH="$RESULTS_DIR/data_quality_report.json" python3 scripts/clean_data.py "$RAW" "$INPUT"
  fi
  [[ -f "$INPUT" ]] || { echo "Cleaned input missing: $INPUT. Run scripts/download_data.sh first." >&2; exit 1; }
else
  [[ -e "$INPUT" ]] || { echo "Synthetic input not found: $INPUT" >&2; exit 1; }
fi

echo "=== 2. MapReduce jobs ($MODE) ==="
if [[ "$MODE" == "local" && -d "$INPUT" ]]; then
  echo "WARNING: local mode on a directory sorts all input on one disk; large inputs need GBs of temp space." >&2
fi
case "$MODE" in hadoop) ./run_hadoop.sh "$INPUT" ;; local) ./run_local.sh "$INPUT" ;; esac

echo "=== 3. Independent verification ==="
# Note: both verifiers re-aggregate the same input with exact integer arithmetic. They validate the
# MapReduce execution; they do not validate the cleaning rules themselves (see tests/test_clean_data.py).
if [[ "$DATASET" == "real" ]]; then python3 scripts/verify_results.py "$INPUT"
else python3 scripts/verify_synthetic_results.py "$INPUT"; fi

echo "=== 4. Publish verified results ==="
rm -rf "$RESULTS_DIR/output.previous"
[[ ! -d "$PUBLISHED_OUTPUT" ]] || mv "$PUBLISHED_OUTPUT" "$RESULTS_DIR/output.previous"
mv "$TMP_OUTPUT" "$PUBLISHED_OUTPUT"; trap - EXIT
export RETAIL_OUTPUT_DIR="$PUBLISHED_OUTPUT"

FINISHED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
if [[ -d "$INPUT" ]]; then
  INPUT_SHA256="$(find "$INPUT" -maxdepth 1 -type f -name 'part-*.tsv' -print0 | sort -z | xargs -0 sha256sum | sha256sum | awk '{print $1}')"
else
  INPUT_SHA256="$(sha256sum "$INPUT" | sha256sum | awk '{print $1}')"
fi
python3 scripts/write_manifest.py --dataset "$DATASET" --results-dir "$RESULTS_DIR" --input "$INPUT" \
  --mode "$MODE" --started-at "$STARTED_AT" --finished-at "$FINISHED_AT" \
  --duration "$(( $(date +%s) - START_SECONDS ))" --sha256 "$INPUT_SHA256"
RETAIL_DATASET_TYPE="$DATASET" python3 scripts/visualize.py
echo "Pipeline complete ($DATASET). Results: $RESULTS_DIR"
