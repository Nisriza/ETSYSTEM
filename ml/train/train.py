import sqlite3
import gzip
import pandas as pd
import numpy as np
import json
import joblib
import os
import re
import sys
import glob
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from fast_forest import fit_forest

TRAIN_DIR = os.path.dirname(os.path.abspath(__file__))
ML_DIR = os.path.dirname(TRAIN_DIR)
# The website reads the model from here.
OUTPUT_DIR = os.path.join(ML_DIR, 'output')
os.makedirs(OUTPUT_DIR, exist_ok=True)
PROJECT_ROOT = os.path.dirname(ML_DIR)

PROGRESS_PATH = os.path.join(OUTPUT_DIR, 'train_progress.json')

COLUMNS = ['date', 'time', 'origin', 'destination', 'ridership_count']


def write_progress(percent, message):
    with open(PROGRESS_PATH, 'w') as f:
        json.dump({'progress': percent, 'log': message}, f)
    print(f'  {percent:>3}%  {message}', file=sys.stderr, flush=True)  # stdout is for the JSON result


def resolve_csv_paths(args):
    """Accept a directory (yearly files, then admin uploads) and/or CSV files."""
    paths = []
    for a in args:
        if os.path.isdir(a):
            matched = sorted(glob.glob(os.path.join(a, 'ets_[0-9][0-9][0-9][0-9].csv')))
            matched += sorted(glob.glob(os.path.join(a, 'ets_historical_*.csv')))
            if not matched:
                matched = sorted(glob.glob(os.path.join(a, '*.csv')))
            paths.extend(matched)
        elif os.path.isfile(a):
            paths.append(a)

    # De-duplicate while preserving order
    seen = set()
    unique = []
    for p in paths:
        key = os.path.abspath(p)
        if key not in seen:
            seen.add(key)
            unique.append(p)
    return unique


def parse_dates(series):
    """Parse ISO (YYYY-MM-DD) and day-first (DD/MM/YYYY) dates into a datetime series."""
    s = series.astype(str).str.strip()
    out = pd.to_datetime(s, format='%Y-%m-%d', errors='coerce')
    mask = out.isna()
    if mask.any():
        fallback = pd.to_datetime(s[mask], dayfirst=True, errors='coerce')
        out.loc[mask] = fallback
    return out


def keep_newest_rows(df):
    """
    Keep one row per date + hour + route. Files are loaded oldest first and admin
    uploads last, so when a new file repeats old rows, the new numbers win.
    """
    key = pd.DataFrame({
        'date': parse_dates(df['date']),
        'hour': parse_hours(df['time']),
        'origin': df['origin'].astype(str).str.strip(),
        'destination': df['destination'].astype(str).str.strip(),
    })
    return df[~key.duplicated(keep='last')].reset_index(drop=True)


def write_route_coverage(df):
    """List the routes the model has learned, so new stations become searchable."""
    pairs = df[['origin', 'destination']].drop_duplicates().sort_values(['origin', 'destination'])
    coverage = {
        'generated_from': 'ml/dataset/ets_*.csv',
        'rows': int(len(df)),
        'origins': sorted(pairs['origin'].unique().tolist()),
        'destinations': sorted(pairs['destination'].unique().tolist()),
        'routes': pairs.to_dict('records'),
    }
    with open(os.path.join(OUTPUT_DIR, 'route_coverage.json'), 'w', encoding='utf-8') as handle:
        json.dump(coverage, handle, indent=2, ensure_ascii=False)


def parse_hours(series):
    """Extract the hour from HH:MM, H:MM:SS or HH:MM:SS strings. Defaults to 12."""
    def hour_from(value):
        m = re.search(r'(\d{1,2}):', str(value))
        if not m:
            return 12
        h = int(m.group(1))
        return h if 0 <= h <= 23 else 12
    return series.map(hour_from).astype(int)


DAILY_FEATURES = ['year', 'month', 'day', 'day_of_week', 'day_of_year', 'days_since_start', 'is_weekend', 'is_holiday']


def demand_level(value, low_max, medium_max, high_max):
    """Map a daily ridership figure onto the four demand bands."""
    if value <= low_max:
        return 'Low'
    if value <= medium_max:
        return 'Medium'
    if value <= high_max:
        return 'High'
    return 'Very High'


def build_daily_predictions(df_train, dates, holiday_dates):
    """
    Train a small date-level model on the daily totals of the training data and
    write one CSV row per calendar date (actual vs predicted + demand level).

    The route-level model predicts one route/time at a time, so its 50/100/250
    thresholds do not make sense for a daily total. The daily bands are therefore
    the quartiles of the observed daily totals, which stay meaningful as new
    years are added to the dataset.
    """
    work = df_train[['ridership_count']].copy()
    work['travel_date'] = dates.dt.strftime('%Y-%m-%d').values
    daily = (
        work.groupby('travel_date', as_index=False)
        .agg(actual_ridership=('ridership_count', 'sum'), records=('ridership_count', 'size'))
    )
    daily['travel_date'] = pd.to_datetime(daily['travel_date'])
    daily = daily.sort_values('travel_date').reset_index(drop=True)

    if len(daily) < 2:
        raise ValueError('Not enough distinct dates to build per-date predictions.')

    travel = daily['travel_date']
    daily['year'] = travel.dt.year
    daily['month'] = travel.dt.month
    daily['day'] = travel.dt.day
    daily['day_of_week'] = travel.dt.dayofweek
    daily['day_of_year'] = travel.dt.dayofyear
    daily['days_since_start'] = (travel - travel.min()).dt.days
    daily['is_weekend'] = daily['day_of_week'].isin([5, 6]).astype(int)
    daily['is_holiday'] = travel.dt.strftime('%Y-%m-%d').isin(holiday_dates).astype(int)

    X_daily = daily[DAILY_FEATURES]
    y_daily = daily['actual_ridership']

    # Fit on every date so the most recent years are reproduced faithfully in the
    # per-date CSV. The holdout score below reports how well it generalises.
    model_daily = RandomForestRegressor(n_estimators=120, random_state=42, n_jobs=-1)
    model_daily.fit(X_daily, y_daily)

    predicted = np.maximum(0, np.round(model_daily.predict(X_daily))).astype(int)
    daily['predicted_ridership'] = predicted
    daily['error'] = daily['predicted_ridership'] - daily['actual_ridership'].astype(int)

    # Time-aware holdout, reported as forecast quality in model_metadata.json.
    split = int(len(daily) * 0.8) if len(daily) >= 10 else len(daily)
    holdout_mae = holdout_rmse = holdout_r2 = 0.0
    if 0 < split < len(daily):
        model_holdout = RandomForestRegressor(n_estimators=60, random_state=42, n_jobs=-1)
        model_holdout.fit(X_daily.iloc[:split], y_daily.iloc[:split])
        holdout_pred = np.maximum(0, np.round(model_holdout.predict(X_daily.iloc[split:])))
        actual_test = y_daily.iloc[split:]
        holdout_mae = float(mean_absolute_error(actual_test, holdout_pred))
        holdout_rmse = float(np.sqrt(mean_squared_error(actual_test, holdout_pred)))
        if len(actual_test) > 1:
            holdout_r2 = float(r2_score(actual_test, holdout_pred))

    # Daily demand bands = quartiles of the observed daily totals.
    q1, q2, q3 = (int(round(v)) for v in daily['actual_ridership'].quantile([0.25, 0.5, 0.75]))
    q1 = max(q1, 1)
    q2 = max(q2, q1 + 1)
    q3 = max(q3, q2 + 1)
    daily['demand_level'] = [
        demand_level(int(v), q1, q2, q3) for v in daily['predicted_ridership']
    ]

    output = pd.DataFrame({
        'date': travel.dt.strftime('%Y-%m-%d'),
        'actual_ridership': daily['actual_ridership'].astype(int),
        'predicted_ridership': daily['predicted_ridership'],
        'error': daily['error'],
        'demand_level': daily['demand_level'],
    })

    output_dir = OUTPUT_DIR
    csv_path = os.path.join(output_dir, 'predictions_by_date.csv')
    output.to_csv(csv_path, index=False, lineterminator='\n')

    joblib.dump(model_daily, os.path.join(output_dir, 'model_daily.pkl'))

    return {
        "dates": int(len(daily)),
        "from": output['date'].iloc[0],
        "to": output['date'].iloc[-1],
        "holdoutMae": round(holdout_mae, 2),
        "holdoutRmse": round(holdout_rmse, 2),
        "holdoutR2": round(holdout_r2, 2),
        "holdoutDates": int(max(0, len(daily) - split)),
        "generatedAt": pd.Timestamp.now().isoformat(),
        "file": "ml/output/predictions_by_date.csv",
        "model": "ml/output/model_daily.pkl",
        "thresholds": {"lowMax": q1, "mediumMax": q2, "highMax": q3},
        "levelMethod": "Quartiles of actual daily ridership in the training dataset."
    }


def train_model():
    start_time = pd.Timestamp.now()

    csv_paths = resolve_csv_paths(sys.argv[1:])

    if not csv_paths:
        print(json.dumps({"error": "No CSV dataset file(s) found."}))
        sys.exit(1)

    write_progress(5, f"Loading {len(csv_paths)} dataset file(s)...")

    frames = []
    for p in csv_paths:
        part = pd.read_csv(p, header=0, names=COLUMNS)
        frames.append(part)

    df = pd.concat(frames, ignore_index=True)
    df = keep_newest_rows(df)

    total_records = len(df)
    if total_records == 0:
        print(json.dumps({"error": "Dataset is empty."}))
        sys.exit(1)

    write_progress(10, f"Loaded {total_records} records from {len(csv_paths)} file(s).")

    df_train = df.copy()

    db_path = os.path.join(PROJECT_ROOT, 'ets_system.db')
    holiday_dates = set()
    try:
        conn = sqlite3.connect(db_path)
        holidays_df = pd.read_sql_query("SELECT date FROM Holidays", conn)
        holiday_dates = set(holidays_df['date'].tolist())
        conn.close()
    except Exception:
        pass

    write_progress(20, "Engineering features...")

    parsed_dates = parse_dates(df_train['date'])
    df_train['day_of_week'] = parsed_dates.dt.dayofweek
    df_train['is_weekend'] = df_train['day_of_week'].isin([5, 6]).astype(int)
    df_train['hour'] = parse_hours(df_train['time'])
    df_train['is_holiday'] = parsed_dates.dt.strftime('%Y-%m-%d').isin(holiday_dates).astype(int)

    df_train['origin'] = df_train['origin'].astype(str).str.strip()
    df_train['destination'] = df_train['destination'].astype(str).str.strip()

    features = ['day_of_week', 'is_weekend', 'hour', 'is_holiday']
    X = df_train[features].copy()
    X_origin = pd.get_dummies(df_train['origin'], prefix='orig')
    X_dest = pd.get_dummies(df_train['destination'], prefix='dest')
    X = pd.concat([X, X_origin, X_dest], axis=1)
    y = df_train['ridership_count']

    # Drop rows with an unusable target or missing core features
    valid = parsed_dates.notna() & y.notna()
    X = X[valid]
    y = y[valid]
    df_train = df_train[valid]

    # Time-aware ordering: sort by date so the test set is the most recent 20%
    order = parsed_dates[valid].argsort().values
    sorted_dates = parsed_dates[valid].iloc[order].reset_index(drop=True)
    X = X.iloc[order].reset_index(drop=True)
    y = y.iloc[order].reset_index(drop=True)
    df_train = df_train.iloc[order].reset_index(drop=True)

    write_progress(30, f"Feature matrix: {X.shape[0]} x {X.shape[1]}. Splitting...")

    split_idx = int(len(X) * 0.8)
    X_train = X.iloc[:split_idx]
    X_test = X.iloc[split_idx:]
    y_train = y.iloc[:split_idx]
    y_test = y.iloc[split_idx:]

    write_progress(50, "Training Random Forest...")
    # Rows with equal values here are trained as one group, which is much faster.
    same = df_train[features + ['origin', 'destination']]
    model = fit_forest(X_train, y_train, same.iloc[:split_idx])
    preds = model.predict(X_test)

    r2 = r2_score(y_test, preds)
    mae = mean_absolute_error(y_test, preds)
    rmse = np.sqrt(mean_squared_error(y_test, preds))

    # The scores above come from the 80:20 split. The newest 20% was only used for
    # checking, so train once more on every row. Otherwise the website model would
    # never learn from a newly uploaded file, which is always the newest data.
    write_progress(70, "Training the final model on all data, including the newest...")
    del model, preds, X_train, X_test, y_train, y_test
    model = fit_forest(X, y, same)

    write_progress(90, "Saving model...")

    # Commit gzip-compressed: ~150 MB raw becomes ~38 MB, below Vercel's 100 MB
    # per-file upload limit. predict.py inflates it in memory at cold start.
    output_dir = OUTPUT_DIR
    model_path = os.path.join(output_dir, 'model.pkl.gz')
    cols_path = os.path.join(output_dir, 'model_cols.pkl')
    with gzip.open(model_path, 'wb', compresslevel=3) as handle:
        joblib.dump(model, handle)
    joblib.dump(list(X.columns), cols_path)

    # Also export a dependency-free copy of the forest for the Vercel Python
    # function. scikit-learn/SciPy cannot fit under Vercel's 225 MB function
    # limit, so api/predict.py walks this binary using only the stdlib.
    # The website uses this file, so a failure here must stop the run instead of
    # reporting success while the old model stays in use.
    from export_forest import export_forest
    forest_path = export_forest(model, output_dir)
    write_route_coverage(df_train)
    write_progress(91, f"Exported the website model to {os.path.basename(forest_path)}.")

    # Train times and popular routes shown to passengers.
    try:
        import contextlib
        import build_route_facts
        with contextlib.redirect_stdout(sys.stderr):  # stdout is for the JSON result
            build_route_facts.main()
    except Exception as exc:
        write_progress(91, f"Train times and popular routes not updated: {exc}")

    # Per-date forecast built from the same training data, rewritten on every run.
    write_progress(92, "Building per-date demand predictions...")
    daily_metrics = None
    try:
        daily_metrics = build_daily_predictions(df_train, sorted_dates, holiday_dates)
        write_progress(97, f"Wrote {daily_metrics['dates']} per-date predictions to ml/output/predictions_by_date.csv.")
    except Exception as exc:
        write_progress(97, f"Per-date predictions skipped: {exc}")
        daily_metrics = {"error": str(exc)}

    files_label = f"{len(csv_paths)} CSV file(s)"
    notes = f"Random Forest trained on {len(df_train)} records from {files_label} (scores from a time-aware 80:20 split; final model uses all rows)."
    end_time = pd.Timestamp.now()
    processing_time_sec = (end_time - start_time).total_seconds()

    metrics = {
        "mae": round(mae, 2),
        "rmse": round(rmse, 2),
        "r2": round(r2, 2),
        "trainedAt": pd.Timestamp.now().isoformat(),
        "totalRecords": total_records,
        "processingTime": round(processing_time_sec, 2),
        "notes": notes
    }
    if daily_metrics is not None:
        metrics["daily"] = daily_metrics

    meta_path = os.path.join(PROJECT_ROOT, 'model_metadata.json')
    with open(meta_path, 'w') as f:
        json.dump(metrics, f)

    write_progress(100, "Training complete.")
    print(json.dumps(metrics), flush=True)


if __name__ == "__main__":
    train_model()
