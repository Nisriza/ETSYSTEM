# ETS ML Training & Prediction (runnable)

This folder contains the reproducible training/prediction workflow for ETS Rider Predict.

## Folder layout
- `ml/training/` - runnable scripts (validate, preprocess, train, evaluate, predict)
- `ml/data/raw/` - optional copy of original historical CSVs
- `ml/data/processed/` - cleaned training dataset (`ets_training_dataset.csv`) + `route_coverage.json`
- `ml/models/` - trained model artifacts + metadata + coverage
- `ml/results/evaluation/` - validation/preprocess/metrics reports
- `ml/results/predictions/` - generated prediction outputs
- `ml/results/charts/` - evaluation charts (if matplotlib installed)
- `ml/logs/` - training logs (optional)

## Data separation (important)
- **Historical ridership (source of truth):** `train/ets_YYYY.csv` (actual ridership). Never modified by user searches or predictions.
- **Processed training dataset:** generated from historical data only (`ml/data/processed/ets_training_dataset.csv`).
- **User search records:** stored in DB table `RouteSearches` by the app (NOT training data, NOT actual ridership).
- **Prediction records:** model outputs (stored separately / returned by API). Never treated as actual ridership.

## Requirements
Python 3.10+ recommended (works with Python 3.14 too, but pinned versions in `ml/requirements.txt` were built for the existing model; for fresh training you can use compatible versions).

Install:
```powershell
cd "C:\Users\nnisr\Downloads\FYP 2\FYP\ETSYSTEM"
python -m pip install -r ml/requirements.txt
# optional for charts:
python -m pip install matplotlib
```

## 1) Validate historical dataset
```powershell
python ml/training/01_validate_dataset.py train --out ml/results/evaluation/validation_report.json
```
Checks required columns, invalid dates/counts, missing routes, duplicates, date range.

## 2) Preprocess into training dataset
```powershell
python ml/training/02_preprocess_dataset.py train --out ml/data/processed/ets_training_dataset.csv --report ml/results/evaluation/preprocess_report.json
```
Optional holiday features (only if you provide a holiday CSV; no dates are fabricated):
```powershell
python ml/training/02_preprocess_dataset.py train --holidays path\to\holidays.csv --out ml/data/processed/ets_training_dataset.csv
```
Holiday CSV format: must contain a `date` column (`YYYY-MM-DD` or `DD/MM/YYYY`).

Outputs:
- `ml/data/processed/ets_training_dataset.csv` (cleaned, chronological, feature columns)
- `ml/data/processed/route_coverage.json` (which origin-destination routes have historical data)

## 3) Train model
```powershell
python ml/training/03_train_model.py --data ml/data/processed/ets_training_dataset.csv --out-dir ml/models --metrics-out ml/results/evaluation/metrics.json
```
What it does:
- chronological 80/20 split (prevents future leakage)
- trains RandomForest
- evaluates MAE/RMSE/R²
- compares against a mean baseline
- saves model + columns + metadata + route coverage

Artifacts:
- `ml/models/model_<version>.pkl`
- `ml/models/model_<version>.cols.pkl`
- `ml/models/model.pkl` / `ml/models/model_cols.pkl` (latest local copy)
- `ml/models/route_coverage.json` (used to block unsupported routes)
- `ml/models/model_metadata.json`
- `model_metadata.json` (project root, for existing app)

## 4) Evaluate
```powershell
python ml/training/04_evaluate_model.py --metrics ml/results/evaluation/metrics.json --out ml/results/evaluation/evaluation_report.json
```

## 5) Generate a prediction (CLI)
```powershell
python ml/training/05_generate_predictions.py --origin "KL Sentral" --destination "Ipoh" --date "2026-12-20" --time "08:00:00" --is-holiday 0
```
If the route/station has no historical coverage, it returns a clearly labelled conservative estimate. The number is stored in `PredictionResults`, never in `Ridership` or training data:
```json
{
  "supported": false,
  "isModelPrediction": false,
  "predictedRidership": null,
  "demandLevel": null,
  "estimate": {
    "predictedRidership": 1,
    "demandLevel": "Low",
    "source": "no_history_fallback",
    "isModelPrediction": false,
    "message": "No verified historical pattern for this route yet. Showing a conservative estimate only."
  }
}
```

## Run the existing app predictor (local)
The app uses `ml/predict.py` (local dev) / `api/predict.py` (Vercel). After training, copy or point the app to the trained model:
```powershell
Copy-Item ml/models/model.pkl ml/model.pkl -Force
Copy-Item ml/models/model_cols.pkl ml/model_cols.pkl -Force
Copy-Item ml/models/route_coverage.json ml/route_coverage.json -Force
```
Then run app:
```powershell
npm run dev
```

## Google Colab
Open `ml/ETS_Training_Colab.ipynb` in Google Colab. It clones this repo, installs `ml/requirements.txt`, validates and preprocesses `train/ets_YYYY.csv`, trains with a chronological split, prints MAE/RMSE/R² against a baseline, exports `ml/model_forest.bin.gz` + `ml/model_columns.json`, and downloads the artifacts. For a private repo, add a GitHub token to the clone URL in the second cell.

## Important limitations (honest)
- Predictions are only reliable for origin-destination routes present in historical training data. New stations/routes with no history receive a labelled conservative estimate (`Low`, 1 passenger) that is never treated as a trained prediction.
- The historical dataset contains date/time/origin/destination/ridership_count rows. The model predicts ridership for the selected route/date/time context; it is a demand estimate, not a guaranteed seat count.
- Do not retrain on user searches or predicted values.
- Vercel cannot run long training jobs; train locally/Colab, then deploy the approved model artifacts.
