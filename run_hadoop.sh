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
# Always load this project's Hadoop configuration. An inherited HADOOP_CONF_DIR can
# otherwise silently select the local filesystem (file:///) instead of HDFS.
if [[ -f "$ROOT/scripts/hadoop_env.sh" ]]; then
  # shellcheck source=scripts/hadoop_env.sh
  source "$ROOT/scripts/hadoop_env.sh"
else
  echo "Hadoop environment helper missing: $ROOT/scripts/hadoop_env.sh" >&2
  exit 1
fi
command -v hdfs >/dev/null || { echo "hdfs not found on PATH; check HADOOP_HOME and scripts/hadoop_env.sh" >&2; exit 1; }
command -v hadoop >/dev/null || { echo "hadoop not found on PATH; check HADOOP_HOME and scripts/hadoop_env.sh" >&2; exit 1; }

FS_DEFAULT="$(hdfs getconf -confKey fs.defaultFS 2>/dev/null || true)"
if [[ "$FS_DEFAULT" != hdfs://* ]]; then
  echo "HDFS configuration error: fs.defaultFS is '${FS_DEFAULT:-unset}', not an hdfs:// URI." >&2
  echo "Expected the project configuration in $ROOT/hadoop/conf/core-site.xml." >&2
  echo "Run: source scripts/hadoop_env.sh, then verify: hdfs getconf -confKey fs.defaultFS" >&2
  exit 1
fi

if ! hdfs dfs -ls / >/dev/null 2>&1; then
  echo "HDFS is not reachable at $FS_DEFAULT." >&2
  echo "Start the single-node services with: scripts/hadoop_start.sh" >&2
  echo "Then check: jps  (expect NameNode and DataNode)" >&2
  echo "If startup fails, inspect NameNode/DataNode logs under "${HADOOP_HOME:-$HOME/hadoop-3.4.2}/logs"." >&2
  exit 1
fi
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
