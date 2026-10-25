# Upgrade notes: per-dataset results (phases 1-5 of the audit plan)

1. Unzip over the project (code only; `data/` and `results/` are not touched).
2. `source .venv/bin/activate && python3 scripts/migrate_results_layout.py`
   moves the current (synthetic) results to `results/synthetic/`, the old Hadoop log/screenshots to
   `results/real/`, and regenerates the synthetic charts with the new labels.
3. Repopulate the real results (about a minute on 33 MB): `./run_pipeline.sh hadoop --dataset real`
   (or `local`). This also restores the real `data_quality_report.json`.
4. Optional: regenerate the synthetic data with original dates (v1.1 default):
   `python3 scripts/generate_synthetic_data.py --source data/cleaned/online_retail_clean.tsv --output data/synthetic/retail_5gb`
   then `./run_pipeline.sh hadoop --dataset synthetic`.
5. Restart the API (`uvicorn backend.main:app --port 8000`) and the frontend (`npm install && npm run dev`).

New: `GET /api/datasets`, `GET /api/dataset`, and a `?dataset=real|synthetic` parameter on every results endpoint.
The dashboard header has a Real/Synthetic switch and shows a banner whenever the synthetic dataset is active.
