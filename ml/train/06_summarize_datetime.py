from pathlib import Path
import argparse
import pandas as pd

TRAIN_DIR = Path(__file__).resolve().parent
OUT_DIR = TRAIN_DIR / "reports"

def load_data():
    files = sorted(TRAIN_DIR.glob("ets_*.csv"))
    if not files:
        raise SystemExit(f"No ets_*.csv files found in {TRAIN_DIR}")

    frames = []
    for f in files:
        d = pd.read_csv(f)
        d.columns = [str(c).strip().lower() for c in d.columns]
        d = d.rename(columns={
            "ridership": "ridership_count",
            "passenger_count": "ridership_count",
            "passengers": "ridership_count",
        })
        frames.append(d)

    df = pd.concat(frames, ignore_index=True)

    df["origin"] = df["origin"].astype(str).str.strip()
    df["destination"] = df["destination"].astype(str).str.strip()
    df["date"] = pd.to_datetime(df["date"], errors="coerce").dt.strftime("%Y-%m-%d")
    df["hour"] = pd.to_numeric(df["time"].astype(str).str.extract(r"(\d{1,2})")[0], errors="coerce")
    df["ridership_count"] = pd.to_numeric(df["ridership_count"], errors="coerce").fillna(0).astype(int)

    df = df.dropna(subset=["date", "hour"])
    df = df[df["hour"].between(0, 23)]
    df["time"] = df["hour"].map(lambda h: f"{int(h):02d}:00:00")

    df = (
        df.groupby(["date", "time", "hour", "origin", "destination"], as_index=False)
          .agg(ridership=("ridership_count", "sum"))
    )
    return df, [f.name for f in files]

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--date", help="Example: 2026-09-29")
    p.add_argument("--station", help="Example: KL Sentral")
    args = p.parse_args()

    df, files = load_data()

    if args.date:
        df = df[df["date"] == args.date]

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    df.to_csv(OUT_DIR / "ets_combined.csv", index=False)

    dt = (
        df.groupby(["date", "time"], as_index=False)
          .agg(
              total_ridership=("ridership", "sum"),
              route_rows=("ridership", "size"),
              origins=("origin", "nunique"),
              destinations=("destination", "nunique"),
          )
          .sort_values(["date", "time"])
    )
    dt.to_csv(OUT_DIR / "ets_datetime_summary.csv", index=False)

    per_day = (
        df.groupby(["date", "hour"], as_index=False)
          .agg(daily_ridership=("ridership", "sum"))
    )

    hours = (
        per_day.groupby("hour", as_index=False)
               .agg(
                   days_with_data=("date", "nunique"),
                   avg_ridership=("daily_ridership", "mean"),
                   median_ridership=("daily_ridership", "median"),
               )
               .round(1)
    )

    route_counts = df.groupby("hour").size().rename("route_rows").reset_index()
    hours = hours.merge(route_counts, on="hour")
    hours["avg_route_rows_per_day"] = (hours["route_rows"] / hours["days_with_data"]).round(1)
    hours.to_csv(OUT_DIR / "ets_typical_hours.csv", index=False)

    board = df
    if args.station:
        board = board[board["origin"] == args.station]

    station = (
        board.groupby(["origin", "date", "time"], as_index=False)
             .agg(
                 boardings=("ridership", "sum"),
                 route_rows=("ridership", "size"),
             )
             .rename(columns={"origin": "station"})
             .sort_values(["station", "date", "time"])
    )
    station.to_csv(OUT_DIR / "ets_station_hour_summary.csv", index=False)

    print(f"Files: {len(files)}")
    print(f"Rows: {len(df):,}")
    print(f"Outputs: {OUT_DIR}")

if __name__ == "__main__":
    main()