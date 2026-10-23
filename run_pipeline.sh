#!/usr/bin/env bash
# Synthetic-first pipeline. Publishes only independently verified results.
# Usage: ./run_pipeline.sh [hadoop|local] [input-file-or-directory]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
MODE="${1:-hadoop}"
INPUT="${2:-$ROOT/data/synthetic/retail_5gb}"
cd "$ROOT"
[[ -e "$INPUT" ]] || { echo "Synthetic input not found: $INPUT" >&2; exit 1; }
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
START_SECONDS="$(date +%s)"
TMP_OUTPUT="$ROOT/results/output.tmp.$$"
PUBLISHED_OUTPUT="$ROOT/results/output"
export RETAIL_INPUT_PATH="$INPUT"
export RETAIL_OUTPUT_DIR="$TMP_OUTPUT"
export RETAIL_DATASET_TYPE="synthetic_benchmark"

cleanup() { rm -rf "$TMP_OUTPUT"; }
trap cleanup EXIT
mkdir -p "$TMP_OUTPUT"
echo "=== 1. Synthetic input: $INPUT ==="
echo "=== 2. MapReduce jobs ($MODE) ==="
case "$MODE" in
  hadoop) ./run_hadoop.sh "$INPUT" ;;
  local) ./run_local.sh "$INPUT" ;;
  *) echo "Unknown mode: $MODE (use hadoop or local)" >&2; exit 1 ;;
esac

echo "=== 3. Independent verification ==="
RETAIL_OUTPUT_DIR="$TMP_OUTPUT" python3 scripts/verify_synthetic_results.py "$INPUT"
echo "=== 4. Publish verified results ==="
PREVIOUS="$ROOT/results/output.previous"
rm -rf "$PREVIOUS"
[[ ! -d "$PUBLISHED_OUTPUT" ]] || mv "$PUBLISHED_OUTPUT" "$PREVIOUS"
mv "$TMP_OUTPUT" "$PUBLISHED_OUTPUT"
trap - EXIT

export RETAIL_OUTPUT_DIR="$PUBLISHED_OUTPUT"
export RETAIL_DATASET_TYPE="synthetic_benchmark"
python3 scripts/visualize.py
FINISHED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
INPUT_SHA256="$(find "$INPUT" -maxdepth 1 -type f -name 'part-*.tsv' -print0 | sort -z | xargs -0 sha256sum | sha256sum | awk '{print $1}')"
mkdir -p "$ROOT/results"
cat > "$ROOT/results/run_manifest.json" <<MANIFEST
{
  "dataset_type": "synthetic_benchmark",
  "input_path": "$INPUT",
  "input_sha256_manifest": "$INPUT_SHA256",
  "execution_mode": "$MODE",
  "started_at": "$STARTED_AT",
  "finished_at": "$FINISHED_AT",
  "duration_seconds": $(( $(date +%s) - START_SECONDS )),
  "verification_status": "passed",
  "note": "Synthetic benchmark data; not original customer/business observations."
}
MANIFEST
# API compatibility: this is benchmark metadata, not a claim that rows were cleaned.
ROWS="unknown"
BYTES="unknown"
if [[ -f "$INPUT/manifest.json" ]]; then
  ROWS="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("generated_rows", "unknown"))' "$INPUT/manifest.json")"
  BYTES="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("actual_bytes", "unknown"))' "$INPUT/manifest.json")"
fi
cat > "$ROOT/results/data_quality_report.json" <<QUALITY
{
  "dataset_type": "synthetic_benchmark",
  "description": "Synthetic benchmark data; no legacy cleaning/rejection statistics apply.",
  "counts": {"input_rows": "$ROWS", "output_rows": "$ROWS", "rows_removed": 0, "duplicate_records": 0},
  "rejected_rows_by_reason": {},
  "cleaning_policy": {"version": "not_applicable_synthetic"},
  "input_bytes": "$BYTES"
}
QUALITY
echo "Pipeline complete. Verified results: $PUBLISHED_OUTPUT"
echo "Manifest: $ROOT/results/run_manifest.json"
