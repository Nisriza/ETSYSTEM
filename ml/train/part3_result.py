"""PART 3 of training: put everything the website needs in ml/output/ets_model.zip.

Keep the file names in step with src/lib/modelPackage.ts.
"""
import gzip
import json
import os
import struct
import sys
import tempfile
import zipfile

import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RESULT = os.path.join(ROOT, 'ml', 'output', 'ets_model.zip')

# Train times and popular routes use only the newest days, so an old timetable
# does not appear.
RECENT_DAYS = 120
# An hour is a normal train time when it appears on at least half as many days
# as the route's most regular hour. This removes one-off holiday trains.
REGULAR_SHARE = 0.5
MIN_DAYS = 3


def forest_file(forest):
    """The trees in a small format that api/predict.py reads without scikit-learn.

    scikit-learn is too big for a Vercel function. Layout (little-endian):
    'ETSFORST', version, trees, features, nodes, then one list for each of:
    first node of every tree, feature, threshold, left, right, value.
    Feature, left and right are -1 at the end of a branch.
    """
    trees = [estimator.tree_ for estimator in forest.estimators_]
    first = np.cumsum([0] + [tree.node_count for tree in trees])

    def join(kind, read):
        return np.concatenate([read(tree, start) for tree, start in zip(trees, first)]).astype(kind).tobytes()

    def child(nodes, start):
        return np.where(nodes >= 0, nodes + start, -1)

    return gzip.compress(b''.join([
        b'ETSFORST', struct.pack('<IIII', 1, len(trees), forest.n_features_in_, first[-1]),
        first[:-1].astype('<i4').tobytes(),
        join('<i2', lambda tree, start: np.maximum(tree.feature, -1)),
        join('<f8', lambda tree, start: tree.threshold),
        join('<i4', lambda tree, start: child(tree.children_left, start)),
        join('<i4', lambda tree, start: child(tree.children_right, start)),
        join('<f4', lambda tree, start: tree.value[:, 0, 0]),
    ]))


def route_coverage(rows):
    """The routes that the model has learned."""
    routes = rows[['origin', 'destination']].drop_duplicates().sort_values(['origin', 'destination'])
    return {
        'rows': len(rows),
        'origins': sorted(routes['origin'].unique()),
        'destinations': sorted(routes['destination'].unique()),
        'routes': routes.to_dict('records'),
    }


def route_facts(all_rows):
    """Not predictions: usual train hours and busiest days, counted from recent data."""
    dates = pd.to_datetime(all_rows['date'])
    recent = all_rows[dates > dates.max() - pd.Timedelta(days=RECENT_DAYS)]
    recent = recent.assign(
        hour=recent['time'].str[:2].astype(int),
        weekday=pd.to_datetime(recent['date']).dt.dayofweek,
    )
    days = recent[['date', 'weekday']].drop_duplicates()
    days_per_weekday = days['weekday'].value_counts().sort_index()

    routes = {}
    for (origin, destination), rows in recent.groupby(['origin', 'destination']):
        hours = rows.groupby('hour')['ridership'].agg(['size', 'mean'])
        regular = hours[hours['size'] >= max(MIN_DAYS, hours['size'].max() * REGULAR_SHARE)]
        if regular.empty:
            continue
        per_weekday = rows.groupby('weekday')['ridership'].sum().reindex(days_per_weekday.index, fill_value=0) / days_per_weekday
        routes[f'{origin}|{destination}'] = {
            'perDay': round(rows['ridership'].sum() / len(days)),
            'hours': [[int(hour), round(mean)] for hour, mean in regular['mean'].items()],
            # 0 = Monday ... 6 = Sunday
            'busyDay': int(per_weekday.idxmax()),
            'quietDay': int(per_weekday.idxmin()),
        }
    return {'from': recent['date'].min(), 'to': recent['date'].max(), 'days': len(days), 'routes': dict(sorted(routes.items()))}


def try_one_prediction(files, route):
    """Ask the website's own code for one prediction with the new model."""
    sys.path.insert(0, os.path.join(ROOT, 'api'))
    import predict
    with tempfile.TemporaryDirectory() as folder:
        for name in ('model_forest.bin.gz', 'model_columns.json', 'route_coverage.json'):
            with open(os.path.join(folder, name), 'wb') as handle:
                handle.write(files[name])
        predict._FOREST_PATH = os.path.join(folder, 'model_forest.bin.gz')
        predict._COLUMNS_PATH = os.path.join(folder, 'model_columns.json')
        predict._COVERAGE_PATHS = [os.path.join(folder, 'route_coverage.json')]
        answer = predict.run_prediction({**route, 'date': '2027-01-08', 'time': '09:00'})
    if not answer['supported']:
        sys.exit('The new model could not make a prediction.')


def run(model, all_rows, rows, summary):
    def as_json(value):
        return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')

    coverage = route_coverage(rows)
    files = {
        'model_forest.bin.gz': forest_file(model['forest']),
        'model_columns.json': as_json(model['columns']),
        'model_metadata.json': as_json(model['scores']),
        'route_coverage.json': as_json(coverage),
        'routeFacts.json': as_json(route_facts(all_rows)),
        'predictions_by_date.csv': model['daily'].to_csv(index=False, lineterminator='\n').encode('utf-8'),
        'cleaning_summary.csv': summary.to_csv(lineterminator='\n').encode('utf-8'),
    }
    try_one_prediction(files, coverage['routes'][0])

    os.makedirs(os.path.dirname(RESULT), exist_ok=True)
    # Written under another name first, so a half-made file is never uploaded.
    with zipfile.ZipFile(RESULT + '.part', 'w', zipfile.ZIP_DEFLATED) as package:
        for name, content in files.items():
            package.writestr(name, content)
    os.replace(RESULT + '.part', RESULT)
    return RESULT
