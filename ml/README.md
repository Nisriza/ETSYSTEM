# ETS ML Training & Prediction

| Folder | What is inside |
|---|---|
| `ml/dataset` | the data only: one file per year, `ets_YYYY.csv` |
| `ml/train` | the training code only |
| `ml/output` | the results only: the model and predictions made by training |
| `ml/uploads` | new uploads waiting for the next training (made when needed) |

## How to retrain

1. On the website, log in as admin and open **Dataset Upload**. It lists the files in `ml/dataset`.
2. If there is new data, choose one or more CSV files and press **Upload**.
3. Tick the files to train with and press **Retrain**. The model learns only from the ticked files.
4. GitHub adds the rows to the right file (rows from 2027 go to `ets_2027.csv`), trains and tests the model, then saves it here.
5. Vercel deploys the website again with the new model.

If a row repeats an old date, hour and route, the new number is used. Old rows are never removed.

This needs `GITHUB_TRAINING_TOKEN` in the Vercel settings (see `.env.example`).

Without the website: add `ets_2027.csv` to `ml/dataset` on GitHub. Training starts by itself.

The first line of every file must be `date,time,origin,destination,ridership`. Each file must be smaller than 100 MB (25 MB when uploaded in the browser; use Git for bigger files).

To train again without a new file: **Actions > Train model > Run workflow**.

If a file has many bad rows, or training fails, nothing is saved and the website keeps the old model.

## What happens during training

| Step | File | Result |
|---|---|---|
| Add uploads | `ml/train/merge_uploads.py` | rows from `ml/uploads` added to `ets_YYYY.csv` |
| 1. Clean the data | `ml/train/clean_data.py` | `ets_cleaned.csv` (not saved on GitHub), `cleaning_summary.csv` |
| 2. Train and test | `ml/train/train.py`, `ml/train/fast_forest.py` | the model files and scores below |
| 3. Try one prediction | `ml/predict.py` | stops if the new model does not work |
| 4. Save | `.github/workflows/train.yml` | a new commit |

## Files the website uses

- `ml/output/model_forest.bin.gz`, `ml/output/model_columns.json` - the trained model
- `ml/output/route_coverage.json` - routes the model knows
- `model_metadata.json` - scores shown on the admin page
- `ml/output/predictions_by_date.csv` - actual and predicted passengers for each date; the admin can download it
- `src/data/routeFacts.json` - recent train hours and popular routes, made by `ml/train/build_route_facts.py`

## Train on your own computer (optional)

```powershell
cd "C:\Users\nnisr\Downloads\FYP 2\FYP\ETSYSTEM"
python -m pip install -r ml/requirements.txt
python ml/train/clean_data.py
python ml/train/train.py ml/output/ets_cleaned.csv
```

## Data separation
- Historical ridership: `ml/dataset/ets_YYYY.csv`. Changed only by admin uploads, never by searches or predictions.
- Processed training dataset: generated from historical CSVs only.
- User searches: stored in `RouteSearches`, not training data.
- Predictions users asked for: stored in `PredictionResults`, never actual ridership.
