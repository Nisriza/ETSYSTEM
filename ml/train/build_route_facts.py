"""Build src/data/routeFacts.json from the historical ridership CSV files.

This is NOT model training. It only counts what happened recently, so the
website can show:
  * the hours when trains normally run on each route (instead of any time), and
  * popular routes in plain words (people per day, busiest hour, busiest day).

Only the most recent WINDOW_DAYS of data are used, so an old timetable does not
appear. The dataset is hourly: 08:00 means "a train between 08:00 and 08:59".

Usage:  python ml/train/build_route_facts.py
Uses only the Python standard library.
"""
import csv
import glob
import json
import os
import re
from collections import defaultdict
from datetime import date, timedelta

ML_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATASET_DIR = os.path.join(ML_DIR, 'dataset')
OUT_PATH = os.path.join(ML_DIR, '..', 'src', 'data', 'routeFacts.json')
WINDOW_DAYS = 120
# An hour counts as a normal train time when it appears on at least half as many
# days as the route's most regular hour. This removes one-off holiday trains.
REGULAR_SHARE = 0.5
MIN_DAYS = 3


def list_dataset_files(dataset_dir=DATASET_DIR):
    """Yearly files first, then admin uploads, so an upload replaces old rows."""
    yearly = sorted(glob.glob(os.path.join(dataset_dir, 'ets_[0-9][0-9][0-9][0-9].csv')))
    uploads = sorted(glob.glob(os.path.join(dataset_dir, 'ets_historical_*.csv')))
    return yearly + uploads


def to_iso(text):
    text = text.strip()
    if re.match(r'^\d{4}-\d{2}-\d{2}$', text):
        return text
    m = re.match(r'^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$', text)
    if not m:
        return None
    return f'{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}'


def read_rows(path):
    with open(path, encoding='utf-8-sig', newline='') as handle:
        reader = csv.reader(handle)
        next(reader, None)
        for row in reader:
            if len(row) < 5:
                continue
            day = to_iso(row[0])
            if day:
                yield day, row[1], row[2].strip(), row[3].strip(), row[4]


def build(paths):
    newest = {p: max((r[0] for r in read_rows(p)), default='') for p in paths}
    last = max(newest.values(), default='')
    if not last:
        raise SystemExit('No dataset rows found.')
    first = (date.fromisoformat(last) - timedelta(days=WINDOW_DAYS - 1)).isoformat()

    records = {}
    for path in paths:
        if newest[path] < first:
            continue
        for day, time, origin, destination, count in read_rows(path):
            if day < first:
                continue
            match = re.match(r'(\d{1,2}):', time)
            if not match:
                continue
            try:
                passengers = int(float(count))
            except ValueError:
                continue
            records[(day, int(match.group(1)), origin, destination)] = passengers

    all_days = {key[0] for key in records}
    weekday_days = defaultdict(int)
    for day in all_days:
        weekday_days[date.fromisoformat(day).weekday()] += 1

    hour_days = defaultdict(lambda: defaultdict(int))
    hour_sum = defaultdict(lambda: defaultdict(int))
    week_sum = defaultdict(lambda: defaultdict(int))
    for (day, hour, origin, destination), passengers in records.items():
        route = f'{origin}|{destination}'
        hour_days[route][hour] += 1
        hour_sum[route][hour] += passengers
        week_sum[route][date.fromisoformat(day).weekday()] += passengers

    routes = {}
    for route in sorted(hour_days):
        days = hour_days[route]
        needed = max(MIN_DAYS, max(days.values()) * REGULAR_SHARE)
        hours = [[h, round(hour_sum[route][h] / days[h])] for h in sorted(days) if days[h] >= needed]
        if not hours:
            continue
        weekday = {d: week_sum[route][d] / n for d, n in weekday_days.items()}
        routes[route] = {
            'perDay': round(sum(hour_sum[route].values()) / len(all_days)),
            'hours': hours,
            # 0 = Monday ... 6 = Sunday
            'busyDay': max(weekday, key=weekday.get),
            'quietDay': min(weekday, key=weekday.get),
        }
    return {'from': min(all_days), 'to': max(all_days), 'days': len(all_days), 'routes': routes}


def main():
    facts = build(list_dataset_files())
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    temp = OUT_PATH + '.tmp'
    with open(temp, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(facts, handle, ensure_ascii=False, separators=(',', ':'))
    os.replace(temp, OUT_PATH)
    print(f"{len(facts['routes'])} routes, {facts['from']} to {facts['to']}")


if __name__ == '__main__':
    main()
