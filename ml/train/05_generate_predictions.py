from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

TRAIN_DIR = Path(__file__).resolve().parent
REPORTS_DIR = TRAIN_DIR / "reports"

FEATURES = ["day_of_week", "is_weekend", "hour", "is_holiday"]


def parse_date(s: str) -> pd.Timestamp:
    dt = pd.to_datetime(s, format="%Y-%m-%d", errors="coerce")
    if pd.isna(dt):
        dt = pd.to_datetime(s, dayfirst=True, errors="coerce")
    if pd.isna(dt):
        raise SystemExit(f"Invalid date: {s}")
    return dt


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate predictions for a route/date/time using trained model.")
    parser.add_argument("--model", default=str(TRAIN_DIR / "models" / "model.pkl"))
    parser.add_argument("--cols", default=str(TRAIN_DIR / "models" / "model_cols.pkl"))
    parser.add_argument("--coverage", default=str(TRAIN_DIR / "models" / "route_coverage.json"))
    parser.add_argument("--origin", required=True)
    parser.add_argument("--destination", required=True)
    parser.add_argument("--date", required=True, help="YYYY-MM-DD or DD/MM/YYYY")
    parser.add_argument("--time", default="08:00:00")
    parser.add_argument("--is-holiday", type=int, default=0)
    parser.add_argument("--out", default=str(REPORTS_DIR / "single_prediction.json"))
    args = parser.parse_args()

    model = joblib.load(args.model)
    cols = joblib.load(args.cols)

    # coverage guard (prevents misleading predictions for unseen station/route)
    cov_path = Path(args.coverage)
    if cov_path.exists():
        cov = json.loads(cov_path.read_text(encoding="utf-8"))
        origins = set(cov.get("origins", []))
        dests = set(cov.get("destinations", []))
        routes = {(r["origin"], r["destination"]) for r in cov.get("routes", [])}
        if args.origin not in origins or args.destination not in dests or (args.origin, args.destination) not in routes:
            message = "No verified historical pattern for this route yet. Showing a conservative estimate only."
            result = {
                "supported": False,
                "isModelPrediction": False,
                "origin": args.origin,
                "destination": args.destination,
                "date": args.date,
                "time": args.time,
                "predictedRidership": None,
                "demandLevel": None,
                "estimate": {
                    "predictedRidership": 1,
                    "demandLevel": "Low",
                    "source": "no_history_fallback",
                    "isModelPrediction": False,
                    "message": message,
                },
                "message": message,
            }
            out = Path(args.out)
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(json.dumps(result, indent=2), encoding="utf-8")
            print(json.dumps(result, indent=2))
            return

    dt = parse_date(args.date)
    hour = int(str(args.time).split(":")[0])
    row = {c: 0 for c in cols}
    row["day_of_week"] = int(dt.dayofweek)
    row["is_weekend"] = 1 if int(dt.dayofweek) in [5, 6] else 0
    row["hour"] = hour
    row["is_holiday"] = int(args.is_holiday)
    for key, val in [(f"orig_{args.origin}", 1), (f"dest_{args.destination}", 1)]:
        if key in row:
            row[key] = val

    X = pd.DataFrame([row], columns=cols)
    pred = float(model.predict(X)[0])
    std = 0.0
    try:
        tree_preds = [float(t.predict(X)[0]) for t in model.estimators_]
        std = float(np.std(tree_preds)) if tree_preds else 0.0
    except Exception:
        pass
    predicted = max(1, int(round(pred)))
    level = "Low" if predicted <= 50 else "Medium" if predicted <= 100 else "High" if predicted <= 250 else "Very High"
    result = {
        "supported": True,
        "isModelPrediction": True,
        "origin": args.origin,
        "destination": args.destination,
        "date": dt.strftime("%Y-%m-%d"),
        "time": args.time,
        "predicted_ridership": predicted,
        "demand_level": level,
        "confidence_std": round(std, 2),
        "model": args.model,
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
