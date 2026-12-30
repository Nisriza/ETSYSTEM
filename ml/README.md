# ETS ML Training & Prediction

All training code and historical CSVs now live in `ml/train/`.

## How to retrain

1. On GitHub, open the folder `ml/train` and choose **Add file > Upload files**.
2. Add the new file, for example `ets_2027.csv` (or a newer `ets_2026.csv` to replace the old one), and press **Commit changes**.
3. Training starts by itself. Follow it in the **Actions** tab, under **Train model**.
4. When it is finished, the new model is saved in this repository and Vercel deploys the website again.

The first line of every file must be `date,time,origin,destination,ridership`. Each file must be smaller than 100 MB (25 MB when uploaded in the browser; use Git for bigger files).

To train again without a new file: **Actions > Train model > Run workflow**.

If a file has many bad rows, or training fails, nothing is saved and the website keeps the old model.

## What happens during training

| Step | File | Result |
|---|---|---|
| 1. Clean the data | `ml/train/clean_data.py` | `ets_cleaned.csv` (not saved on GitHub), `cleaning_summary.csv` |
| 2. Train and test | `ml/train/train.py` | the model files and scores below |
| 3. Try one prediction | `ml/predict.py` | stops if the new model does not work |
| 4. Save | `.github/workflows/train.yml` | a new commit |

## Files the website uses

- `ml/model_forest.bin.gz`, `ml/model_columns.json` - the trained model
- `ml/route_coverage.json` - routes the model knows
- `model_metadata.json` - scores shown on the admin page
- `src/data/routeFacts.json` - recent train hours and popular routes, made by `ml/build_route_facts.py`

## Train on your own computer (optional)

```powershell
cd "C:\Users\nnisr\Downloads\FYP 2\FYP\ETSYSTEM"
python -m pip install -r ml/requirements.txt
python ml/train/clean_data.py
python ml/train/train.py ml/train/ets_cleaned.csv
```

## Data separation
- Historical ridership: `ml/train/ets_YYYY.csv`. Never modified by searches or predictions.
- Processed training dataset: generated from historical CSVs only.
- User searches: stored in `RouteSearches`, not training data.
- Predictions users asked for: stored in `PredictionResults`, never actual ridership.
