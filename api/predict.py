"""Vercel Python function that runs the bundled ridership model.

Route: POST /api/predict

The Node/Express function cannot spawn a Python child process on Vercel, so
prediction moved into its own Python function. It reuses the exact same model
and feature engineering as ml/predict.py, but keeps the model loaded in memory
between warm invocations to avoid re-reading the 143 MB pickle every time.
"""

import json
import os
import re
from datetime import datetime
from http.server import BaseHTTPRequestHandler

import joblib
import numpy as np
import pandas as pd

# Vercel's working directory is the project base. Resolving from __file__ also
# makes the function work when invoked directly during local testing.
_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_MODEL_PATH = os.path.join(_PROJECT_ROOT, 'ml', 'model.pkl')
_COLS_PATH = os.path.join(_PROJECT_ROOT, 'ml', 'model_cols.pkl')

_model = None
_model_cols = None


def _load_model():
    global _model, _model_cols
    if _model is None:
        _model = joblib.load(_MODEL_PATH)
        _model_cols = joblib.load(_COLS_PATH)
    return _model, _model_cols


def _parse_date(value):
    """ISO (YYYY-MM-DD) or day-first (DD/MM/YYYY), matching ml/predict.py."""
    text = str(value or '').strip()
    for fmt in ('%Y-%m-%d', '%d/%m/%Y'):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    return None


def _parse_hour(value):
    match = re.search(r'(\d{1,2}):', str(value or ''))
    if not match:
        return 12
    hour = int(match.group(1))
    return hour if 0 <= hour <= 23 else 12


def run_prediction(payload):
    model, cols = _load_model()

    origin = str(payload.get('origin') or '')
    destination = str(payload.get('destination') or '')
    is_holiday = int(payload.get('isHoliday') or 0)

    dt = _parse_date(payload.get('date')) or datetime.now()
    day_of_week = int(dt.weekday())

    row = {col: 0 for col in cols}
    row['day_of_week'] = day_of_week
    row['is_weekend'] = 1 if day_of_week in (5, 6) else 0
    row['hour'] = _parse_hour(payload.get('time'))
    row['is_holiday'] = is_holiday

    origin_col = 'orig_' + origin
    destination_col = 'dest_' + destination
    if origin_col in row:
        row[origin_col] = 1
    if destination_col in row:
        row[destination_col] = 1

    frame = pd.DataFrame([row], columns=cols)
    prediction = model.predict(frame)[0]

    try:
        tree_predictions = [float(tree.predict(frame)[0]) for tree in model.estimators_]
        std = float(np.std(tree_predictions)) if tree_predictions else 0.0
    except Exception:
        std = 0.0

    return {
        'predictedRidership': max(10, int(round(float(prediction)))),
        'std': round(std, 2),
    }


def _send(handler, status, payload):
    body = json.dumps(payload).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json')
    handler.send_header('Content-Length', str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            length = int(self.headers.get('Content-Length') or 0)
            raw = self.rfile.read(length) if length else b'{}'
            payload = json.loads(raw.decode('utf-8') or '{}')
            if not os.path.exists(_MODEL_PATH) or not os.path.exists(_COLS_PATH):
                result = {'predictedRidership': 1, 'error': 'Model files are missing.'}
            else:
                result = run_prediction(payload)
            status = 200
        except Exception as exc:  # keep the Node caller's fallback path working
            result = {'predictedRidership': 1, 'error': str(exc)}
            status = 200
        _send(self, status, result)

    def do_GET(self):
        _send(self, 200, {
            'ok': True,
            'modelAvailable': os.path.exists(_MODEL_PATH) and os.path.exists(_COLS_PATH),
        })

    def log_message(self, fmt, *args):
        # Keep Vercel logs focused on real errors.
        return
