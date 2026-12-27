from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

ML_DIR = Path(__file__).resolve().parents[1]
ROOT = ML_DIR.parent
TRAIN_DIR = Path(__file__).resolve().parent
REPORTS_DIR = TRAIN_DIR / "reports"

# Kept compatible with the existing predictor (ml/predict.py / api/predict.py)
FEATURES = ["day_of_week", "is_weekend", "hour", "is_holiday"]


def load_dataset(path: Path) -> pd.DataFrame:
    df = pd.read_csv(path)
    required = {"date", "time", "origin", "destination", "ridership_count"}
    missing = required - set(df.columns)
    if missing:
        raise SystemExit(f"Processed dataset is missing columns: {sorted(missing)}")
    return df


def build_matrix(df: pd.DataFrame):
    work = df.copy()
    work["date"] = pd.to_datetime(work["date"], errors="coerce")
    work = work.dropna(subset=["date"]).copy()
    work["origin"] = work["origin"].astype(str).str.strip()
    work["destination"] = work["destination"].astype(str).str.strip()

    # ensure feature columns exist
    work["day_of_week"] = work["date"].dt.dayofweek
    work["is_weekend"] = work["day_of_week"].isin([5, 6]).astype(int)
    # hour from time if missing
    if "hour" not in work.columns:
        work["hour"] = work["time"].astype(str).str.extract(r"(\d{1,2}):", expand=False)
    work["hour"] = pd.to_numeric(work["hour"], errors="coerce").fillna(12).astype(int)
    work["hour"] = work["hour"].where((work["hour"] >= 0) & (work["hour"] <= 23), 12)
    if "is_holiday" not in work.columns:
        if "is_public_holiday" in work.columns:
            work["is_holiday"] = pd.to_numeric(work["is_public_holiday"], errors="coerce").fillna(0).astype(int)
        else:
            work["is_holiday"] = 0
    else:
        work["is_holiday"] = pd.to_numeric(work["is_holiday"], errors="coerce").fillna(0).astype(int)

    X = work[FEATURES].copy()
    X = pd.concat([X, pd.get_dummies(work["origin"], prefix="orig"), pd.get_dummies(work["destination"], prefix="dest")], axis=1)
    y = pd.to_numeric(work["ridership_count"], errors="coerce").fillna(0).astype(float)

    # chronological order
    order = work["date"].argsort(kind="mergesort")
    work = work.iloc[order].reset_index(drop=True)
    X = X.iloc[order].reset_index(drop=True)
    y = y.iloc[order].reset_index(drop=True)
    return work, X, y


def baseline_predict(y_train: pd.Series, n: int) -> np.ndarray:
    # simple baseline: global mean of training period
    return np.full(n, float(y_train.mean()))


def main() -> None:
    parser = argparse.ArgumentParser(description="Train ETS ridership model from processed dataset.")
    parser.add_argument("--data", default=str(TRAIN_DIR / "ets_training_dataset.csv"), help="Processed training CSV")
    parser.add_argument("--out-dir", default=str(TRAIN_DIR / "models"), help="Directory to save model artifacts")
    parser.add_argument("--metrics-out", default=str(REPORTS_DIR / "metrics.json"), help="Metrics JSON output")
    parser.add_argument("--n-estimators", type=int, default=20)
    parser.add_argument("--test-size", type=float, default=0.2)
    args = parser.parse_args()

    data_path = Path(args.data)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    Path(args.metrics_out).parent.mkdir(parents=True, exist_ok=True)

    df = load_dataset(data_path)
    work, X, y = build_matrix(df)
    if len(X) < 20:
        raise SystemExit("Not enough rows to train. Need at least 20 usable rows.")

    split = int(len(X) * (1 - args.test_size))
    split = min(max(split, 1), len(X) - 1)
    X_train, X_test = X.iloc[:split], X.iloc[split:]
    y_train, y_test = y.iloc[:split], y.iloc[split:]

    model = RandomForestRegressor(n_estimators=args.n_estimators, random_state=42, n_jobs=-1)
    model.fit(X_train, y_train)
    pred = np.maximum(0, model.predict(X_test))

    mae = float(mean_absolute_error(y_test, pred))
    rmse = float(np.sqrt(mean_squared_error(y_test, pred)))
    r2 = float(r2_score(y_test, pred)) if len(y_test) > 1 else 0.0

    bpred = baseline_predict(y_train, len(y_test))
    baseline = {
        "mae": float(mean_absolute_error(y_test, bpred)),
        "rmse": float(np.sqrt(mean_squared_error(y_test, bpred))),
        "r2": float(r2_score(y_test, bpred)) if len(y_test) > 1 else 0.0,
    }

    version = pd.Timestamp.now().strftime("%Y%m%d_%H%M%S")
    model_path = out_dir / f"model_{version}.pkl"
    cols_path = out_dir / f"model_{version}.cols.pkl"
    joblib.dump(model, model_path)
    joblib.dump(list(X.columns), cols_path)

    # also write "latest" pointers for local/Vercel use
    latest_model = out_dir / "model.pkl"
    latest_cols = out_dir / "model_cols.pkl"
    joblib.dump(model, latest_model)
    joblib.dump(list(X.columns), latest_cols)
    # convenience copies for existing app paths
    ML_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, ML_DIR / 'model.pkl')
    joblib.dump(list(X.columns), ML_DIR / 'model_cols.pkl')

    # route/station coverage for safe prediction gating
    routes = (
        work.groupby(["origin", "destination"]).size().reset_index(name="rows")
        .sort_values(["origin", "destination"])
    )
    coverage = {
        "version": version,
        "rows": int(len(work)),
        "date_min": str(work["date"].min().date()),
        "date_max": str(work["date"].max().date()),
        "origins": sorted(work["origin"].unique().tolist()),
        "destinations": sorted(work["destination"].unique().tolist()),
        "routes": routes.to_dict(orient="records"),
    }
    (out_dir / "route_coverage.json").write_text(json.dumps(coverage, indent=2), encoding="utf-8")
    (out_dir / f"route_coverage_{version}.json").write_text(json.dumps(coverage, indent=2), encoding="utf-8")
    # convenient copies for local predictor / deployment bundle
    (ML_DIR / 'route_coverage.json').write_text(json.dumps(coverage, indent=2), encoding='utf-8')

    metadata = {
        "version": version,
        "trainedAt": pd.Timestamp.now().isoformat(),
        "data": str(data_path),
        "totalRecords": int(len(work)),
        "trainRecords": int(len(X_train)),
        "testRecords": int(len(X_test)),
        "features": FEATURES,
        "featureCount": int(X.shape[1]),
        "split": {"type": "chronological", "test_size": args.test_size},
        "metrics": {"mae": round(mae, 4), "rmse": round(rmse, 4), "r2": round(r2, 4)},
        "baseline_mean": {k: round(v, 4) for k, v in baseline.items()},
        "model_path": str(model_path),
        "cols_path": str(cols_path),
        "coverage_path": str(out_dir / "route_coverage.json"),
        "notes": "RandomForest trained on processed historical ridership. Predictions should only be served for routes/stations present in training coverage.",
    }
    (out_dir / "model_metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    Path(args.metrics_out).write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    # convenience copy at project root for existing app code
    (ROOT / "model_metadata.json").write_text(json.dumps({
        "mae": round(mae, 2),
        "rmse": round(rmse, 2),
        "r2": round(r2, 2),
        "trainedAt": metadata["trainedAt"],
        "totalRecords": metadata["totalRecords"],
        "notes": f"Random Forest trained on {metadata['totalRecords']} records (chronological split). Model v{version}."
    }, indent=2), encoding="utf-8")

    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
