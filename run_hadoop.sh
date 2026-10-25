#!/usr/bin/env bash
# Hadoop Streaming pipeline for a TSV file OR a directory of partition TSVs.
# Usage: ./run_hadoop.sh [input-file-or-directory]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
INPUT="${1:?usage: run_hadoop.sh <input-file-or-directory>}"
HDFS_BASE="${HDFS_BASE:-/retail_run}"
HDFS_INPUT="$HDFS_BASE/input"
NUM_REDUCERS="${NUM_REDUCERS:-1}"
OUT="${RETAIL_OUTPUT_DIR:-$ROOT/results/output}"
JOBS=(sales_by_product sales_by_country top_selling_products monthly_sales)
if [[ -z "${HADOOP_CONF_DIR:-}" && -f "$ROOT/scripts/hadoop_env.sh" ]]; then source "$ROOT/scripts/hadoop_env.sh"; fi
command -v hadoop >/dev/null || { echo "hadoop not found on PATH" >&2; exit 1; }
[[ -e "$INPUT" ]] || { echo "Input not found: $INPUT" >&2; exit 1; }
if [[ -z "${STREAMING_JAR:-}" ]]; then
  STREAMING_JAR=$(find "${HADOOP_HOME:?set HADOOP_HOME or STREAMING_JAR}/share/hadoop/tools/lib" -maxdepth 1 -name 'hadoop-streaming-*.jar' -print -quit)
fi
[[ -f "$STREAMING_JAR" ]] || { echo "Hadoop Streaming jar not found: $STREAMING_JAR" >&2; exit 1; }

# Replace only this dataset's dedicated HDFS input path ($HDFS_BASE/input).
hdfs dfs -rm -r -f -skipTrash "$HDFS_INPUT" >/dev/null 2>&1 || true
hdfs dfs -mkdir -p "$HDFS_INPUT"
if [[ -d "$INPUT" ]]; then
  shopt -s nullglob
  PARTS=("$INPUT"/part-*.tsv)
  ((${#PARTS[@]} > 0)) || { echo "No part-*.tsv files found in $INPUT" >&2; exit 1; }
  hdfs dfs -put "${PARTS[@]}" "$HDFS_INPUT/"
else
  hdfs dfs -put "$INPUT" "$HDFS_INPUT/"
fi
hdfs dfs -ls "$HDFS_INPUT"

for job in "${JOBS[@]}"; do
  job_dir="$ROOT/mapreduce/$job"
  hdfs_out="$HDFS_BASE/output/$job"
  echo ">> Running $job"
  hdfs dfs -rm -r -f -skipTrash "$hdfs_out" >/dev/null 2>&1 || true
  hadoop jar "$STREAMING_JAR" \
    -D mapreduce.job.name="retail-${RETAIL_DATASET_ID:-run}-$job" \
    -D mapreduce.job.reduces="$NUM_REDUCERS" \
    -files "$job_dir/mapper.py,$job_dir/reducer.py" \
    -mapper "python3 mapper.py" -combiner "python3 reducer.py" \
    -reducer "python3 reducer.py" -input "$HDFS_INPUT/*" -output "$hdfs_out"
  mkdir -p "$OUT/$job"
  hdfs dfs -cat "$hdfs_out/part-*" > "$OUT/$job/part-00000"
  echo "   -> $OUT/$job/part-00000"
done
