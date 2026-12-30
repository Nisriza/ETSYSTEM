# ETS ML Training & Prediction

| Folder | What is inside |
|---|---|
| `ml/dataset` | the data only: one file per year, `ets_YYYY.csv` |
| `ml/train` | the training code only |
| `ml/output` | the results only: the model and predictions made by training |

## Train a new model

1. Double-click `TRAIN_MODEL.bat` in the project folder. It copies new data from GitHub first.
2. Press Enter to use every year, or type the years, for example `2025 2026`.
3. Wait about 5 minutes. The window shows three parts:

| Part | Code | Result |
|---|---|---|
| 1. Cleaning | `ml/train/clean_data.py` | `ml/output/ets_cleaned.csv`, `cleaning_summary.csv` |
| 2. Training | `ml/train/train.py`, `fast_forest.py`, `export_forest.py`, `build_route_facts.py` | the model and its scores |
| 3. Result | `ml/train/make_model.py` | `ml/output/ets_model.zip` |

4. On the website, log in as admin, open **Data & Model** and upload `ets_model.zip`.
5. The website uses the new model after about 1 to 2 minutes.

If a file has many bad rows, or training fails, no `ets_model.zip` is made and the website keeps the old model.

## Add historical data

On the website, open **Data & Model** and upload CSV files. The first line must be `date,time,origin,destination,ridership`.
Rows from 2027 go to `ets_2027.csv`. Old rows stay. If a row repeats an old date, hour and route, the new number is used.
The predictions change only after a new model is trained and uploaded.

Uploading needs `GITHUB_TRAINING_TOKEN` in the Vercel settings (see `.env.example`).

## Files the website uses

- `ml/output/model_forest.bin.gz`, `ml/output/model_columns.json` - the trained model
- `ml/output/route_coverage.json` - routes the model knows
- `model_metadata.json` - scores shown on the admin page
- `ml/output/predictions_by_date.csv` - actual and predicted passengers for each date; the admin can download it
- `src/data/routeFacts.json` - recent train hours and popular routes, made by `ml/train/build_route_facts.py`

## Data separation
- Historical ridership: `ml/dataset/ets_YYYY.csv`. Changed only by admin uploads, never by searches or predictions.
- Processed training dataset: generated from historical CSVs only.
- User searches: stored in `RouteSearches`, not training data.
- Predictions users asked for: stored in `PredictionResults`, never actual ridership.
