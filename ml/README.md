# ETS ML Training & Prediction

All training code and historical CSVs now live in `ml/train/`.

## Folder layout
- `ml/train/ets_YYYY.csv` - real historical ridership (source of truth)
- `ml/train/01_validate_dataset.py` - validate historical CSVs
- `ml/train/02_preprocess_dataset.py` - build cleaned training dataset
- `ml/train/03_train_model.py` - train Random Forest
- `ml/train/04_evaluate_model.py` - report evaluation
- `ml/train/05_generate_predictions.py` - test one prediction
- `ml/train/06_summarize_datetime.py` - combine by date/time for reference
- `ml/train/train.py` - used by the admin Retrain button: trains on `ets_YYYY.csv` plus admin uploads (`ets_historical_*.csv`) together
- `ml/build_route_facts.py` - counts recent data into `src/data/routeFacts.json` (train hours and popular routes); not model training
- `ml/train/reports/` - generated reports
- `ml/train/models/` - local training model artifacts
- `ml/model_forest.bin.gz`, `ml/model_columns.json`, `ml/route_coverage.json` - files used by the app

## After retraining

Press **Update Live Website** on the admin model page (local app only). It commits and pushes only these files, and Vercel then updates the live website: `ml/model_forest.bin.gz`, `ml/model_columns.json`, `ml/route_coverage.json`, `model_metadata.json` and `src/data/routeFacts.json`.

## Data separation
- Historical ridership: `ml/train/ets_YYYY.csv`. Never modified by searches or predictions.
- Processed training dataset: generated from historical CSVs only.
- User searches: stored in `RouteSearches`, not training data.
- Predictions: stored in `PredictionResults`, never actual ridership.

## Install

```powershell
cd "C:\Users\nnisr\Downloads\FYP 2\FYP\ETSYSTEM"
python -m pip install -r ml/requirements.txt
```

## Run from the ETSYSTEM folder

Validate:

```powershell
python ml/train/01_validate_dataset.py ml/train --out ml/train/reports/validation_report.json
```

Combine history by date/time:

```powershell
python ml/train/06_summarize_datetime.py
python ml/train/06_summarize_datetime.py --date 2026-09-29
python ml/train/06_summarize_datetime.py --station "KL Sentral"
```

Outputs:

```text
ml\train\reports\ets_combined.csv
ml\train\reports\ets_datetime_summary.csv
ml\train\reports\ets_typical_hours.csv
ml\train\reports\ets_station_hour_summary.csv
```

Full training pipeline:

```powershell
python ml/train/01_validate_dataset.py ml/train
python ml/train/02_preprocess_dataset.py ml/train --out ml/train/ets_training_dataset.csv
python ml/train/03_train_model.py --data ml/train/ets_training_dataset.csv --out-dir ml/train/models
python ml/train/04_evaluate_model.py
python ml/train/05_generate_predictions.py --origin "Butterworth" --destination "KL Sentral" --date "2026-12-25" --time "08:00:00"
```

## Google Colab

Open `ml/ETS_Training_Colab.ipynb`. It uses `ml/train/` for all scripts and historical CSVs.

## Important

The date/time reports are reference only. Do not train on them, on user searches, or on predictions.
