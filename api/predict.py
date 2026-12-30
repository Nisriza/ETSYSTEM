"""Vercel Python function that runs the bundled ridership model.

Route: POST /api/predict

The Node/Express function cannot spawn a Python child process on Vercel, so
prediction moved into its own Python function.

Vercel caps a Python function bundle at 225 MB. scikit-learn imports SciPy
(~200 MB on Linux), so this function deliberately uses only the Python standard
library: the RandomForest is exported by ``ml/train/part3_result.py`` to
``ml/output/model_forest.bin.gz`` and walked directly. Feature names live in
``ml/output/model_columns.json``. Cold start reads ~12 MB instead of a 143 MB pickle.
"""

import gzip
import json
import math
import os
import re
import struct
import sys
from array import array
from datetime import datetime
from http.server import BaseHTTPRequestHandler

_MAGIC = b'ETSFORST'
_VERSION = 1

# Website spelling -> spelling used in the historical dataset.
# Keep in step with src/lib/stationNames.ts.
STATION_ALIASES = {
    'Tanjung Malim': 'Tanjong Malim',
    'Bandar Tasik Selatan': 'Bandar Tasek Selatan',
    'Tampin': 'Pulau Sebang (Tampin)',
    'Pulau Sebang/Tampin': 'Pulau Sebang (Tampin)',
}

_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_FOREST_PATH = os.path.join(_PROJECT_ROOT, 'ml', 'output', 'model_forest.bin.gz')
_COLUMNS_PATH = os.path.join(_PROJECT_ROOT, 'ml', 'output', 'model_columns.json')
_COVERAGE_PATHS = [
    os.path.join(_PROJECT_ROOT, 'ml', 'output', 'route_coverage.json'),
]

_forest = None
_columns = None
_column_index = None
_coverage = None
_coverage_loaded = False
_covered_routes = None


def _read_array(data, offset, typecode, count):
    arr = array(typecode)
    width = arr.itemsize
    arr.frombytes(data[offset:offset + width * count])
    if sys.byteorder == 'big' and width > 1:
        arr.byteswap()
    return arr, offset + width * count


def _load_forest():
    global _forest, _columns, _column_index
    if _forest is not None:
        return _forest, _columns, _column_index

    with gzip.open(_FOREST_PATH, 'rb') as handle:
        data = handle.read()

    if data[:8] != _MAGIC:
        raise ValueError('Unsupported model file')
    version, n_trees, n_features, n_nodes = struct.unpack_from('<IIII', data, 8)
    if version != _VERSION:
        raise ValueError(f'Unsupported model version {version}')

    offset = 24
    offsets, offset = _read_array(data, offset, 'i', n_trees)
    features, offset = _read_array(data, offset, 'h', n_nodes)
    thresholds, offset = _read_array(data, offset, 'd', n_nodes)
    lefts, offset = _read_array(data, offset, 'i', n_nodes)
    rights, offset = _read_array(data, offset, 'i', n_nodes)
    values, offset = _read_array(data, offset, 'f', n_nodes)

    with open(_COLUMNS_PATH, 'r', encoding='utf-8') as handle:
        columns = json.load(handle)
    if len(columns) != n_features:
        raise ValueError('Column list does not match model feature count')

    _forest = {
        'offsets': offsets,
        'features': features,
        'thresholds': thresholds,
        'lefts': lefts,
        'rights': rights,
        'values': values,
    }
    _columns = columns
    _column_index = {name: i for i, name in enumerate(columns)}
    return _forest, _columns, _column_index


def _predict_tree(forest, start, row):
    features = forest['features']
    thresholds = forest['thresholds']
    lefts = forest['lefts']
    rights = forest['rights']
    values = forest['values']
    index = start
    while True:
        left = lefts[index]
        if left < 0:
            return values[index]
        if row[features[index]] <= thresholds[index]:
            index = left
        else:
            index = rights[index]


def _load_coverage():
    global _coverage, _coverage_loaded
    if _coverage_loaded:
        return _coverage
    for path in _COVERAGE_PATHS:
        if os.path.exists(path):
            try:
                with open(path, 'r', encoding='utf-8') as f:
                    _coverage = json.load(f)
                    break
            except Exception:
                _coverage = None
    _coverage_loaded = True
    return _coverage


def _has_past_data(origin, destination):
    """False when no passenger was ever recorded on this route."""
    global _covered_routes
    if _covered_routes is None:
        coverage = _load_coverage() or {}
        _covered_routes = {(r.get('origin'), r.get('destination')) for r in coverage.get('routes', [])}
    # Without the list nothing is known, so no warning is shown.
    return not _covered_routes or (origin, destination) in _covered_routes


def _parse_date(value):
    """ISO (YYYY-MM-DD) or day-first (DD/MM/YYYY)."""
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


def _no_prediction(payload, message, reason):
    """No number and no level: a made-up estimate would look like an empty train.

    ``reason`` is 'no_data' (station not in the historical data) or 'unavailable'
    (model or service problem), so the website can explain which one it is.
    """
    return {
        'supported': False,
        'isModelPrediction': False,
        'reason': reason,
        'origin': str(payload.get('origin') or ''),
        'destination': str(payload.get('destination') or ''),
        'date': str(payload.get('date') or ''),
        'time': str(payload.get('time') or ''),
        'predictedRidership': None,
        'demandLevel': None,
        'message': message,
    }


def run_prediction(payload):
    forest, columns, column_index = _load_forest()

    origin = str(payload.get('origin') or '')
    destination = str(payload.get('destination') or '')
    is_holiday = int(payload.get('isHoliday') or 0)
    data_origin = STATION_ALIASES.get(origin, origin)
    data_destination = STATION_ALIASES.get(destination, destination)

    # The model must know both stations. A route without past data still gets a
    # number, estimated from other routes at the same stations.
    if 'orig_' + data_origin not in column_index or 'dest_' + data_destination not in column_index:
        return _no_prediction(
            payload,
            'Crowd estimate not available for this route yet.',
            'no_data',
        )

    dt = _parse_date(payload.get('date')) or datetime.now()
    day_of_week = int(dt.weekday())
    hour = _parse_hour(payload.get('time'))

    row = [0.0] * len(columns)
    if 'day_of_week' in column_index:
        row[column_index['day_of_week']] = float(day_of_week)
    if 'is_weekend' in column_index:
        row[column_index['is_weekend']] = 1.0 if day_of_week in (5, 6) else 0.0
    if 'hour' in column_index:
        row[column_index['hour']] = float(hour)
    if 'is_holiday' in column_index:
        row[column_index['is_holiday']] = float(is_holiday)
    origin_col = 'orig_' + data_origin
    destination_col = 'dest_' + data_destination
    if origin_col in column_index:
        row[column_index[origin_col]] = 1.0
    if destination_col in column_index:
        row[column_index[destination_col]] = 1.0

    tree_predictions = [
        _predict_tree(forest, start, row) for start in forest['offsets']
    ]
    if tree_predictions:
        prediction = sum(tree_predictions) / len(tree_predictions)
        variance = sum((p - prediction) ** 2 for p in tree_predictions) / len(tree_predictions)
        std = math.sqrt(variance)
    else:
        prediction = 0.0
        std = 0.0

    predicted = max(1, int(round(float(prediction))))
    if predicted <= 50:
        demand_level = 'Low'
    elif predicted <= 100:
        demand_level = 'Medium'
    elif predicted <= 250:
        demand_level = 'High'
    else:
        demand_level = 'Very High'

    # Match the shape returned by the Express route in server.ts so the
    # dashboard can render the result card without any client-side guessing.
    return {
        'supported': True,
        'isModelPrediction': True,
        'origin': origin,
        'destination': destination,
        'date': dt.strftime('%d/%m/%Y'),
        'time': str(payload.get('time') or ''),
        'predictedRidership': predicted,
        'demandLevel': demand_level,
        'hasPastData': _has_past_data(data_origin, data_destination),
        'std': round(std, 2),
        'confidenceStd': round(std, 2),
    }


def _error_result(payload, message):
    result = _no_prediction(payload, 'The prediction service is not available right now.', 'unavailable')
    result['error'] = message
    return result


def _send(handler, status, payload):
    body = json.dumps(payload).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json')
    handler.send_header('Content-Length', str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def _model_available():
    return os.path.exists(_FOREST_PATH) and os.path.exists(_COLUMNS_PATH)


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            length = int(self.headers.get('Content-Length') or 0)
            raw = self.rfile.read(length) if length else b'{}'
            payload = json.loads(raw.decode('utf-8') or '{}')
            if not _model_available():
                result = _error_result(payload, 'Model files are missing.')
            else:
                result = run_prediction(payload)
            status = 200
        except Exception as exc:  # keep the Node caller's fallback path working
            result = _error_result({}, str(exc))
            status = 200
        _send(self, status, result)

    def do_GET(self):
        _send(self, 200, {
            'ok': True,
            'modelAvailable': _model_available(),
        })

    def log_message(self, fmt, *args):
        # Keep Vercel logs focused on real errors.
        return


if __name__ == '__main__':
    # npm run dev calls: python api/predict.py '{"origin": ..., "destination": ...}'
    request = json.loads(sys.argv[1])
    try:
        print(json.dumps(run_prediction(request)))
    except Exception as exc:
        print(json.dumps(_error_result(request, str(exc))))
