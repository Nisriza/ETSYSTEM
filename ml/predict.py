"""Local command-line predictor used by `npm run dev`.

Usage: python ml/predict.py ORIGIN DESTINATION DATE TIME IS_HOLIDAY

It runs the same code and the same model file (ml/output/model_forest.bin.gz) as the
live website, so local and live results always match.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'api'))

# api/ is first on the path, so this is api/predict.py and not this file.
import predict as live_predictor  # noqa: E402


def main():
    origin, destination, date, time, is_holiday = (sys.argv[1:] + [''] * 5)[:5]
    payload = {
        'origin': origin,
        'destination': destination,
        'date': date,
        'time': time,
        'isHoliday': is_holiday or 0,
    }
    try:
        result = live_predictor.run_prediction(payload)
    except Exception as exc:
        result = live_predictor._error_result(payload, str(exc))
    print(json.dumps(result))


if __name__ == '__main__':
    main()
