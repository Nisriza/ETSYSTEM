from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

TRAIN_DIR = Path(__file__).resolve().parent
REPORTS_DIR = TRAIN_DIR / "reports"

REQUIRED_COLS = ["date", "time", "origin", "destination", "ridership_count"]
ALIASES = {
    "ridership": "ridership_count",
    "passenger_count": "ridership_count",
    "passengers": "ridership_count",
    "origin_station": "origin",
    "destination_station": "destination",
    "travel_date": "date",
    "travel_time": "time",
}


def normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    rename = {c: ALIASES.get(str(c).strip().lower(), str(c).strip().lower()) for c in df.columns}
    return df.rename(columns=rename)


def parse_dates(series: pd.Series) -> pd.Series:
    s = series.astype(str).str.strip()
    out = pd.to_datetime(s, format="%Y-%m-%d", errors="coerce")
    mask = out.isna()
    if mask.any():
        out.loc[mask] = pd.to_datetime(s[mask], dayfirst=True, errors="coerce")
    return out


def parse_hour(series: pd.Series) -> pd.Series:
    extracted = series.astype(str).str.extract(r"(\d{1,2}):", expand=False)
    hours = pd.to_numeric(extracted, errors="coerce").fillna(12).astype(int)
    return hours.where((hours >= 0) & (hours <= 23), 12)


def load_inputs(inputs: list[str]) -> pd.DataFrame:
    paths: list[Path] = []
    for raw in inputs:
        p = Path(raw)
        if p.is_dir():
            found = sorted(p.glob("ets_*.csv"))
            paths.extend(found if found else sorted(p.glob("*.csv")))
        else:
            paths.append(p)
    paths = list(dict.fromkeys(paths))
    if not paths:
        raise SystemExit("No input CSV files found.")

    frames = []
    for p in paths:
        df = normalize_columns(pd.read_csv(p))
        df["_source_file"] = p.name
        frames.append(df)
    return pd.concat(frames, ignore_index=True)


def load_holidays(path: str | None) -> set[str]:
    if not path:
        return set()
    p = Path(path)
    if not p.exists():
        return set()
    df = pd.read_csv(p)
    df = normalize_columns(df)
    col = "date" if "date" in df.columns else df.columns[0]
    dates = parse_dates(df[col])
    return set(dates.dropna().dt.strftime("%Y-%m-%d").tolist())


def main() -> None:
    parser = argparse.ArgumentParser(description="Preprocess ETS historical ridership data into a training dataset.")
    parser.add_argument("inputs", nargs="*", help="CSV files or directories containing ets_YYYY.csv (default: this folder)")
    parser.add_argument("--holidays", default="", help="Optional holidays CSV with a date column (ISO or DD/MM/YYYY)")
    parser.add_argument("--out", default=str(TRAIN_DIR / "ets_training_dataset.csv"), help="Output processed CSV")
    parser.add_argument("--report", default=str(REPORTS_DIR / "preprocess_report.json"), help="Output JSON report")
    args = parser.parse_args()
    if not args.inputs:
        args.inputs = [str(TRAIN_DIR)]

    df = load_inputs(args.inputs)
    missing = [c for c in REQUIRED_COLS if c not in df.columns]
    if missing:
        raise SystemExit(f"Missing required columns: {missing}")

    work = df[REQUIRED_COLS].copy()
    work["origin"] = work["origin"].astype(str).str.strip()
    work["destination"] = work["destination"].astype(str).str.strip()
    work["time"] = work["time"].astype(str).str.strip()
    work["ridership_count"] = pd.to_numeric(work["ridership_count"], errors="coerce")
    work["parsed_date"] = parse_dates(work["date"])

    before = len(work)
    work = work.dropna(subset=["parsed_date", "ridership_count"]).copy()
    work = work[(work["origin"] != "") & (work["destination"] != "") & (work["origin"].str.lower() != "nan") & (work["destination"].str.lower() != "nan")]
    work["ridership_count"] = work["ridership_count"].round().astype(int)
    work = work[work["ridership_count"] >= 0]

    # normalize date/time
    work["date"] = work["parsed_date"].dt.strftime("%Y-%m-%d")
    work["hour"] = parse_hour(work["time"])
    work["time"] = work["hour"].map(lambda h: f"{int(h):02d}:00:00")

    # aggregate duplicate records for same date/time/route (keeps true totals)
    grouped = (
        work.groupby(["date", "time", "hour", "origin", "destination"], as_index=False)["ridership_count"]
        .sum()
    )

    # calendar features
    d = pd.to_datetime(grouped["date"])
    grouped["year"] = d.dt.year
    grouped["month"] = d.dt.month
    grouped["day"] = d.dt.day
    grouped["day_of_week"] = d.dt.dayofweek  # Monday=0
    grouped["day_name"] = d.dt.day_name()
    grouped["is_weekend"] = grouped["day_of_week"].isin([5, 6]).astype(int)
    grouped["day_of_year"] = d.dt.dayofyear
    grouped["week_of_year"] = d.dt.isocalendar().week.astype(int)

    holiday_dates = load_holidays(args.holidays or None)
    grouped["is_public_holiday"] = grouped["date"].isin(holiday_dates).astype(int)

    # holiday-adjacent features (computed from provided holiday list; no guessing)
    if holiday_dates:
        holiday_dt = set(pd.to_datetime(list(holiday_dates)))
        day_before = set((pd.Series(list(holiday_dt)) - pd.Timedelta(days=1)).dt.strftime("%Y-%m-%d"))
        day_after = set((pd.Series(list(holiday_dt)) + pd.Timedelta(days=1)).dt.strftime("%Y-%m-%d"))
        grouped["is_day_before_public_holiday"] = grouped["date"].isin(day_before).astype(int)
        grouped["is_day_after_public_holiday"] = grouped["date"].isin(day_after).astype(int)
    else:
        grouped["is_day_before_public_holiday"] = 0
        grouped["is_day_after_public_holiday"] = 0

    grouped = grouped.sort_values(["date", "time", "origin", "destination"]).reset_index(drop=True)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    grouped.to_csv(out, index=False)

    # coverage artifact used by prediction API to block unsupported routes/stations
    station_origins = sorted(grouped["origin"].unique().tolist())
    station_destinations = sorted(grouped["destination"].unique().tolist())
    route_counts = (
        grouped.groupby(["origin", "destination"]).size().reset_index(name="rows")
        .sort_values(["origin", "destination"])
    )
    coverage = {
        "generated_from": str(out),
        "rows": int(len(grouped)),
        "date_min": grouped["date"].min(),
        "date_max": grouped["date"].max(),
        "origins": station_origins,
        "destinations": station_destinations,
        "routes": route_counts.to_dict(orient="records"),
    }
    coverage_path = out.parent / "route_coverage.json"
    coverage_path.write_text(json.dumps(coverage, indent=2), encoding="utf-8")

    report = {
        "input_rows": before,
        "output_rows": int(len(grouped)),
        "dropped_rows": int(before - len(grouped)),
        "date_min": grouped["date"].min(),
        "date_max": grouped["date"].max(),
        "distinct_origins": int(grouped["origin"].nunique()),
        "distinct_destinations": int(grouped["destination"].nunique()),
        "distinct_routes": int(len(route_counts)),
        "holiday_dates_loaded": int(len(holiday_dates)),
        "holiday_feature_note": "Holiday flags are based only on provided holiday dates; no holiday dates were fabricated.",
        "output": str(out),
        "coverage": str(coverage_path),
    }
    report_path = Path(args.report)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
