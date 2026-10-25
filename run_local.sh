#!/usr/bin/env bash
# Local MapReduce simulation. Intended for samples/small partitions; large 5 GB
# input requires substantial temporary disk for sort. Prefer run_pipeline.sh hadoop.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
INPUT="${1:?usage: run_local.sh <input-file-or-directory>}"
OUT="${RETAIL_OUTPUT_DIR:-$ROOT/results/output}"
JOBS=(sales_by_product sales_by_country top_selling_products monthly_sales)
[[ -e "$INPUT" ]] || { echo "Input not found: $INPUT" >&2; exit 1; }
if [[ -d "$INPUT" ]]; then
  shopt -s nullglob; INPUTS=("$INPUT"/part-*.tsv)
else INPUTS=("$INPUT"); fi
((${#INPUTS[@]} > 0)) || { echo "No TSV inputs found in $INPUT" >&2; exit 1; }
for job in "${JOBS[@]}"; do
  echo ">> Running $job"
  mkdir -p "$OUT/$job"
  start=$(date +%s)
  cat "${INPUTS[@]}" \
    | python3 "$ROOT/mapreduce/$job/mapper.py" \
    | LC_ALL=C sort -T "${TMPDIR:-/tmp}" -t $'\t' -k1,1 \
    | python3 "$ROOT/mapreduce/$job/reducer.py" \
    > "$OUT/$job/part-00000"
  echo "   $(wc -l < "$OUT/$job/part-00000" | tr -d ' ') keys written in $(( $(date +%s) - start ))s"
done
