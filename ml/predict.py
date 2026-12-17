import sys
import re
import gzip
import pandas as pd
import numpy as np
import joblib
import os
import json

FALLBACK_RIDERSHIP = 1
FALLBACK_DEMAND_LEVEL = 'Low'


def parse_date(date_str):
    """Parse ISO (YYYY-MM-DD) or day-first (DD/MM/YYYY) dates."""
    s = str(date_str).strip()
    dt = pd.to_datetime(s, format='%Y-%m-%d', errors='coerce')
    if pd.isna(dt):
        dt = pd.to_datetime(s, dayfirst=True, errors='coerce')
    return dt


def parse_hour(time_str):
    """Extract hour from HH:MM, H:MM:SS or HH:MM:SS."""
    m = re.search(r'(\d{1,2}):', str(time_str))
    if not m:
        return 12
    h = int(m.group(1))
    return h if 0 <= h <= 23 else 12


def load_coverage():
    for p in [
        os.path.join(os.path.dirname(__file__), 'route_coverage.json'),
        os.path.join(os.path.dirname(__file__), 'models', 'route_coverage.json'),
        os.path.join(os.path.dirname(__file__), 'data', 'processed', 'route_coverage.json'),
    ]:
        if os.path.exists(p):
            try:
                with open(p, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except Exception:
                return None
    return None


def is_supported(coverage, origin, destination, model_cols):
    # Strongest check: explicit route coverage generated from historical training data.
    if coverage:
        origins = set(coverage.get('origins', []))
        dests = set(coverage.get('destinations', []))
        routes = {(r.get('origin'), r.get('destination')) for r in coverage.get('routes', [])}
        return origin in origins and destination in dests and (origin, destination) in routes

    # Fallback when no coverage artifact exists: require the model to have seen both stations.
    # This prevents fabricated predictions for completely new stations.
    origin_col = f'orig_{origin}'
    dest_col = f'dest_{destination}'
    return origin_col in model_cols and dest_col in model_cols


def fallback_result(origin, destination, date_str, time_str, message, source):
    """Conservative, clearly-labelled estimate for unsupported routes/errors."""
    return {
        "supported": False,
        "isModelPrediction": False,
        "origin": str(origin or ""),
        "destination": str(destination or ""),
        "date": str(date_str or ""),
        "time": str(time_str or ""),
        "predictedRidership": None,
        "demandLevel": None,
        "estimate": {
            "predictedRidership": FALLBACK_RIDERSHIP,
            "demandLevel": FALLBACK_DEMAND_LEVEL,
            "source": source,
            "isModelPrediction": False,
            "message": message,
        },
        "message": message,
    }


def predict():
    origin = destination = date_str = time_str = ''
    try:
        origin = sys.argv[1]
        destination = sys.argv[2]
        date_str = sys.argv[3]
        time_str = sys.argv[4]
        is_holiday = int(sys.argv[5])

        ml_dir = os.path.dirname(__file__)
        # The committed model is gzip-compressed to stay under Vercel's 100 MB
        # per-file upload limit; older local checkouts may still have model.pkl.
        model_path = os.path.join(ml_dir, 'model.pkl.gz')
        if not os.path.exists(model_path):
            model_path = os.path.join(ml_dir, 'model.pkl')
        cols_path = os.path.join(ml_dir, 'model_cols.pkl')

        if not os.path.exists(model_path) or not os.path.exists(cols_path):
            print(json.dumps(fallback_result(
                origin, destination, date_str, time_str,
                "Prediction model is not trained yet.",
                "model_unavailable",
            )))
            sys.exit(0)

        if model_path.endswith('.gz'):
            with gzip.open(model_path, 'rb') as handle:
                model = joblib.load(handle)
        else:
            model = joblib.load(model_path)
        model_cols = joblib.load(cols_path)

        coverage = load_coverage()
        if not is_supported(coverage, origin, destination, model_cols):
            print(json.dumps(fallback_result(
                origin, destination, date_str, time_str,
                "No verified historical pattern for this route yet. Showing a conservative estimate only.",
                "no_history_fallback",
            )))
            return

        # Feature extraction
        dt = parse_date(date_str)
        day_of_week = int(dt.dayofweek)
        is_weekend = 1 if day_of_week in [5, 6] else 0
        hour = parse_hour(time_str)

        # Build a single row aligned to the training schema in one pass
        row = {col: 0 for col in model_cols}
        row['day_of_week'] = day_of_week
        row['is_weekend'] = is_weekend
        row['hour'] = hour
        row['is_holiday'] = is_holiday

        origin_col = f'orig_{origin}'
        dest_col = f'dest_{destination}'
        if origin_col in row:
            row[origin_col] = 1
        if dest_col in row:
            row[dest_col] = 1

        df_input = pd.DataFrame([row], columns=model_cols)

        pred = model.predict(df_input)[0]
        # Confidence: standard deviation across individual trees (Random Forest)
        try:
            tree_preds = [float(t.predict(df_input)[0]) for t in model.estimators_]
            std = float(np.std(tree_preds)) if tree_preds else 0.0
        except Exception:
            std = 0.0
        final_prediction = max(10, int(round(pred)))
        print(json.dumps({
            "supported": True,
            "isModelPrediction": True,
            "origin": origin,
            "destination": destination,
            "date": date_str,
            "time": time_str,
            "predictedRidership": final_prediction,
            "demandLevel": FALLBACK_DEMAND_LEVEL if final_prediction <= 50 else (
                "Medium" if final_prediction <= 100 else (
                    "High" if final_prediction <= 250 else "Very High"
                )
            ),
            "std": round(std, 2),
        }))
    except Exception as e:
        # Conservative failsafe, never labelled as a model prediction.
        print(json.dumps(fallback_result(
            origin, destination, date_str, time_str,
            f"Prediction service unavailable. Showing a conservative estimate only: {e}",
            "error_fallback",
        )))

if __name__ == "__main__":
    predict()
