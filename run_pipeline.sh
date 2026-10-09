#!/usr/bin/env bash
# End-to-end pipeline:
#   download -> clean -> MapReduce (local or Hadoop) -> verify -> graphs
#
# Usage: ./run_pipeline.sh [local|hadoop]     (default: local)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
MODE="${1:-local}"
cd "$ROOT"
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
START_SECONDS="$(date +%s)"
TMP_OUTPUT="$ROOT/results/output.tmp.$$"
PUBLISHED_OUTPUT="$ROOT/results/output"

[[ -f "data/raw/Online Retail.xlsx" ]] || ./scripts/download_data.sh

echo "=== 1. Data cleaning ==="
python3 scripts/clean_data.py

echo "=== 2. MapReduce jobs ($MODE) ==="
rm -rf "$TMP_OUTPUT"
mkdir -p "$TMP_OUTPUT"
export RETAIL_OUTPUT_DIR="$TMP_OUTPUT"
case "$MODE" in
  local)  ./run_local.sh ;;
  hadoop) ./run_hadoop.sh ;;
  *) echo "Unknown mode: $MODE (use local or hadoop)"; exit 1 ;;
esac

echo "=== 3. Verifying results ==="
python3 scripts/verify_results.py

echo "=== 4. Publishing verified output ==="
rm -rf "$PUBLISHED_OUTPUT.previous"
if [[ -d "$PUBLISHED_OUTPUT" ]]; then
  mv "$PUBLISHED_OUTPUT" "$PUBLISHED_OUTPUT.previous"
fi
mv "$TMP_OUTPUT" "$PUBLISHED_OUTPUT"
unset RETAIL_OUTPUT_DIR

echo "=== 5. Graphs & summary tables ==="
python3 scripts/visualize.py

FINISHED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
INPUT_FILE="$ROOT/data/cleaned/online_retail_clean.tsv"
INPUT_SHA256="$(sha256sum "$INPUT_FILE" | awk '{print $1}')"
cat > "$ROOT/results/run_manifest.json" <<EOF
{
  "input_file": "$INPUT_FILE",
  "input_sha256": "$INPUT_SHA256",
  "cleaning_policy_version": "2026-10-09",
  "execution_mode": "$MODE",
  "started_at": "$STARTED_AT",
  "finished_at": "$FINISHED_AT",
  "duration_seconds": $(( $(date +%s) - START_SECONDS )),
  "verification_status": "passed"
}
EOF
