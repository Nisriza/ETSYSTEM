from __future__ import annotations

import argparse
import json
from pathlib import Path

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
    rename = {}
    for c in df.columns:
        key = str(c).strip().lower()
        rename[c] = ALIASES.get(key, key)
    out = df.rename(columns=rename)
    # keep only known columns but don't fail if extra columns exist
    return out


def parse_dates(series: pd.Series) -> pd.Series:
    s = series.astype(str).str.strip()
    out = pd.to_datetime(s, format="%Y-%m-%d", errors="coerce")
    mask = out.isna()
    if mask.any():
        out.loc[mask] = pd.to_datetime(s[mask], dayfirst=True, errors="coerce")
    return out


def validate(paths: list[Path]) -> dict:
    frames = []
    issues: list[str] = []
    for p in paths:
        if not p.exists():
            issues.append(f"Missing file: {p}")
            continue
        df = normalize_columns(pd.read_csv(p))
        df["_source_file"] = p.name
        frames.append(df)

    if not frames:
        return {"ok": False, "issues": issues or ["No readable CSV files."], "rows": 0}

    df = pd.concat(frames, ignore_index=True)
    missing = [c for c in REQUIRED_COLS if c not in df.columns]
    if missing:
        issues.append(f"Missing required columns: {missing}. Found: {list(df.columns)}")
        return {"ok": False, "issues": issues, "rows": len(df)}

    work = df[REQUIRED_COLS + ["_source_file"]].copy()
    work["origin"] = work["origin"].astype(str).str.strip()
    work["destination"] = work["destination"].astype(str).str.strip()
    work["time"] = work["time"].astype(str).str.strip()
    work["ridership_count"] = pd.to_numeric(work["ridership_count"], errors="coerce")
    parsed = parse_dates(work["date"])

    bad_date = int(parsed.isna().sum())
    bad_count = int(work["ridership_count"].isna().sum())
    bad_route = int(((work["origin"] == "") | (work["destination"] == "") | (work["origin"] == "nan") | (work["destination"] == "nan")).sum())
    duplicates = int(work.duplicated(subset=REQUIRED_COLS).sum())

    if bad_date:
        issues.append(f"{bad_date} rows have invalid dates (expected YYYY-MM-DD or DD/MM/YYYY).")
    if bad_count:
        issues.append(f"{bad_count} rows have invalid ridership_count values.")
    if bad_route:
        issues.append(f"{bad_route} rows have missing origin/destination.")

    # usable rows
    usable = work[(~parsed.isna()) & (~work["ridership_count"].isna()) & (work["origin"] != "") & (work["destination"] != "")].copy()
    usable["parsed_date"] = parsed.loc[usable.index]

    summary = {
        "ok": bad_date == 0 and bad_count == 0 and bad_route == 0 and len(missing) == 0,
        "files": [str(p) for p in paths],
        "rows": int(len(work)),
        "usable_rows": int(len(usable)),
        "duplicate_rows": duplicates,
        "invalid_dates": bad_date,
        "invalid_ridership": bad_count,
        "missing_route": bad_route,
        "date_min": usable["parsed_date"].min().strftime("%Y-%m-%d") if len(usable) else None,
        "date_max": usable["parsed_date"].max().strftime("%Y-%m-%d") if len(usable) else None,
        "distinct_origins": int(usable["origin"].nunique()),
        "distinct_destinations": int(usable["destination"].nunique()),
        "issues": issues,
    }
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate ETS historical ridership CSV dataset(s).")
    parser.add_argument("inputs", nargs="*", help="CSV files or directories containing ets_YYYY.csv (default: this folder)")
    parser.add_argument("--out", default=str(REPORTS_DIR / "validation_report.json"), help="Where to write the JSON report")
    args = parser.parse_args()
    if not args.inputs:
        args.inputs = [str(TRAIN_DIR)]

    paths: list[Path] = []
    for raw in args.inputs:
        p = Path(raw)
        if p.is_dir():
            found = sorted(p.glob("ets_*.csv"))
            paths.extend(found if found else sorted(p.glob("*.csv")))
        else:
            paths.append(p)
    paths = list(dict.fromkeys(paths))

    report = validate(paths)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    if not report.get("ok"):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
