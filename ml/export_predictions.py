"""Work out the prediction for every route and hour that has a train.

Used by the admin "Update Live Website" button (src/lib/liveModel.ts).

stdin:  [[origin, destination, [hour, ...]], ...]
stdout: [[origin, destination, weekday, hour, passengers, std], ...]
        weekday 1 = Monday ... 7 = Sunday

It calls the same function as a normal prediction, so the numbers always match.
The model learns from the route, weekday and hour only, so one normal week
covers every date.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'api'))

import predict as live_predictor  # noqa: E402

# 4 January 2027 is a Monday.
WEEK = [f'2027-01-{day:02d}' for day in range(4, 11)]


def main():
    rows = []
    for origin, destination, hours in json.load(sys.stdin):
        for weekday, date in enumerate(WEEK, start=1):
            for hour in hours:
                result = live_predictor.run_prediction({
                    'origin': origin, 'destination': destination, 'date': date, 'time': f'{hour:02d}:00',
                })
                if not result['supported']:
                    break
                rows.append([origin, destination, weekday, hour, result['predictedRidership'], result['std']])
    json.dump(rows, sys.stdout)


if __name__ == '__main__':
    main()
