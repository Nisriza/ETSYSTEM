"""START HERE to train a new model. All the training code is in this one file.

    PART 1  Cleaning   removes bad rows
    PART 2  Training   Random Forest and its scores, with public holidays
    PART 3  Result     makes ml/output/ets_model.zip

Then upload ets_model.zip on the website: Admin > Data & Model.
"""
import glob
import gzip
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

ML_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(ML_DIR)
DATASET_DIR = os.path.join(ML_DIR, 'dataset')
SAVED_HOLIDAYS = os.path.join(ML_DIR, 'holidays.csv')
RESULT = os.path.join(ML_DIR, 'output', 'ets_model.zip')

try:
    import numpy as np
    import pandas as pd
    from joblib import Parallel, delayed
    from sklearn.ensemble import RandomForestRegressor
    from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
except ModuleNotFoundError as error:
    print(f'{error}\nRun this once, then start again:\n'
          f'"{sys.executable}" -m pip install -r "{os.path.join(ML_DIR, "requirements.txt")}"')
    try:
        input('\nPress Enter to close.')
    except EOFError:
        pass
    sys.exit(1)


# ======================================================================
# PART 1 - CLEANING
# Cleans the yearly files (ml/dataset/ets_YYYY.csv). The files are never changed.
# ======================================================================

COLUMNS = ['date', 'time', 'origin', 'destination', 'ridership']
# More bad rows than this means the file itself is wrong, so training stops.
MAX_BAD_SHARE = 0.05

# Other spelling -> spelling used in the dataset.
# Keep in step with src/lib/stationNames.ts.
STATION_NAMES = {
    'Tanjung Malim': 'Tanjong Malim',
    'Bandar Tasik Selatan': 'Bandar Tasek Selatan',
    'Tampin': 'Pulau Sebang (Tampin)',
    'Pulau Sebang/Tampin': 'Pulau Sebang (Tampin)',
}


def read_table(path):
    table = pd.read_csv(path, dtype=str, encoding='utf-8-sig')
    table.columns = table.columns.str.strip().str.lower()
    table = table.rename(columns={'ridership_count': 'ridership'})
    missing = [column for column in COLUMNS if column not in table.columns]
    if missing:
        sys.exit(f'{os.path.basename(path)}: missing columns {missing}. The first line must be: {",".join(COLUMNS)}')
    return table[COLUMNS]


def read_files():
    paths = sorted(glob.glob(os.path.join(DATASET_DIR, 'ets_[0-9][0-9][0-9][0-9].csv')))
    if not paths:
        sys.exit('No ets_YYYY.csv files found in ml/dataset.')
    tables = []
    for path in paths:
        name = os.path.basename(path)
        tables.append(read_table(path).assign(file=name))
    return pd.concat(tables, ignore_index=True)


def clean(df):
    """Return the clean rows, and how many rows were removed from each file."""
    # 1. Extra spaces
    for column in COLUMNS:
        df[column] = df[column].str.strip()

    # 2. Date: 2026-01-31 or 31/01/2026. Time: 8:05 becomes 08:00
    date = pd.to_datetime(df['date'], format='%Y-%m-%d', errors='coerce')
    date = date.fillna(pd.to_datetime(df['date'], format='%d/%m/%Y', errors='coerce'))
    hour = pd.to_numeric(df['time'].str.extract(r'^(\d{1,2}):\d{2}')[0], errors='coerce')

    # 3. Station names
    df['origin'] = df['origin'].replace(STATION_NAMES)
    df['destination'] = df['destination'].replace(STATION_NAMES)

    # 4. Bad rows. Each row is counted once, under the first problem found.
    ridership = pd.to_numeric(df['ridership'], errors='coerce')
    problems = {
        'missing_value': df[COLUMNS].fillna('').eq('').any(axis=1),
        # The year must be the same as in the file name (ets_2026.csv).
        'wrong_date': date.isna() | (date.dt.year.astype('Int64').astype(str) != df['file'].str[4:8]),
        'wrong_time': ~hour.between(0, 23),
        'wrong_ridership': ridership.isna() | (ridership < 0) | (ridership % 1 != 0),
        'same_station': df['origin'] == df['destination'],
    }
    df['problem'] = ''
    for name, is_bad in problems.items():
        df.loc[is_bad.fillna(True).astype(bool) & (df['problem'] == ''), 'problem'] = name

    good = df['problem'] == ''
    df.loc[good, 'date'] = date[good].dt.strftime('%Y-%m-%d')
    df.loc[good, 'time'] = hour[good].astype(int).astype(str).str.zfill(2) + ':00'

    # 5. Repeated rows: same date, hour and route. The last one is kept.
    repeated = df[good].duplicated(['date', 'time', 'origin', 'destination'], keep='last')
    df.loc[repeated[repeated].index, 'problem'] = 'repeated_row'

    summary = df.groupby('file').size().rename('original_rows').to_frame()
    for name in [*problems, 'repeated_row']:
        summary[name] = (df['problem'] == name).groupby(df['file']).sum()
    summary['clean_rows'] = (df['problem'] == '').groupby(df['file']).sum()

    result = df.loc[df['problem'] == '', COLUMNS].copy()
    result['ridership'] = result['ridership'].astype(float).astype(int)
    result = result.sort_values(['date', 'time', 'origin', 'destination'], ignore_index=True)
    return result, summary


def run_cleaning(files):
    """Every file is checked, but only the rows of the chosen files are used.

    Returns: clean rows of all files, clean rows of the chosen files, summary.
    """
    all_rows, summary = clean(read_files())
    summary.insert(0, 'used_in_training', ['yes' if name in files else 'no' for name in summary.index])
    used = summary[summary['used_in_training'] == 'yes']

    print(f'\n{"File":<15}{"Rows":>12}{"Removed":>10}')
    for name, row in used.iterrows():
        print(f'{name:<15}{row["clean_rows"]:>12,}{row["original_rows"] - row["clean_rows"]:>10,}')

    bad = used.drop(columns=['used_in_training', 'original_rows', 'clean_rows', 'repeated_row']).sum(axis=1)
    too_bad = used.index[bad > used['original_rows'] * MAX_BAD_SHARE].tolist()
    if too_bad:
        sys.exit(f'Too many bad rows in {", ".join(too_bad)}. Fix the file and try again.')

    # Clean rows of ets_2026.csv always have a date in 2026.
    rows = all_rows[all_rows['date'].str[:4].isin([name[4:8] for name in files])].reset_index(drop=True)
    return all_rows, rows, summary

# ======================================================================
# PART 2 - TRAINING: public holidays
# Malaysian public holidays from Google's public calendar. Google keeps only a
# few past years, so every date is also saved in ml/holidays.csv. Without
# internet, the training uses that file.
# ======================================================================

CALENDAR = 'https://calendar.google.com/calendar/ical/en.malaysia%23holiday%40group.v.calendar.google.com/public/basic.ics'

# States with an ETS station. A holiday only in other states (Sabah, Kelantan...) is not used.
ETS_STATES = re.compile('Johor|Kedah|Kuala Lumpur|Malacca|Negeri Sembilan|Penang|Perak|Perlis|Selangor')
# Many people travel home for these, so the model looks further around them.
FESTIVALS = 'Hari Raya|Chinese New Year|Diwali|Deepavali'
NEAR_HOLIDAY = 7    # days
NEAR_FESTIVAL = 10  # days
SHOW_NEAR = 2       # the website names a holiday this many days away


def read_google():
    with urllib.request.urlopen(CALENDAR, timeout=20) as answer:
        text = re.sub(r'\r?\n[ \t]', '', answer.read().decode('utf-8'))
    rows = []
    for event in text.split('BEGIN:VEVENT')[1:]:
        def field(name):
            found = re.search(rf'^{name}[^:\r\n]*:(.*)$', event, re.MULTILINE)
            return re.sub(r'\\([,;\\])', r'\1', found[1].strip()) if found else ''
        about = field('DESCRIPTION')
        # Valentine's Day and similar are "Observance", not a public holiday.
        if not about.startswith('Public holiday') or (' in ' in about and not ETS_STATES.search(about)):
            continue
        name = re.sub(r'\s*\((?:regional holiday|tentative)\)', '', field('SUMMARY'))
        rows.append((pd.to_datetime(field('DTSTART')[:8], format='%Y%m%d').strftime('%Y-%m-%d'), name))
    if not rows:
        raise ValueError('the calendar is empty')
    return pd.DataFrame(rows, columns=['date', 'name'])


def load_holidays():
    """Table with date and name, oldest first."""
    saved = pd.read_csv(SAVED_HOLIDAYS, dtype=str) if os.path.exists(SAVED_HOLIDAYS) else None
    try:
        table = read_google()
    except (OSError, ValueError) as error:
        if saved is None:
            raise SystemExit(f'Google Calendar cannot be read ({error}) and ml/holidays.csv is missing.')
        print('Google Calendar cannot be read. Using the holidays saved in ml/holidays.csv.')
        return saved
    if saved is not None:  # keep the years that Google has removed
        table = pd.concat([saved[~saved['date'].str[:4].isin(table['date'].str[:4])], table])
    table = table.drop_duplicates().sort_values(['date', 'name'], ignore_index=True)
    table.to_csv(SAVED_HOLIDAYS, index=False, lineterminator='\n')
    return table


def days_around(dates, holidays, most):
    """Days until the next holiday and since the last one. `most` means that far or further."""
    days = pd.to_datetime(pd.Series(dates)).to_numpy().astype('datetime64[D]')
    known = np.unique(pd.to_datetime(holidays).to_numpy().astype('datetime64[D]'))
    far = np.timedelta64(most, 'D')
    known = np.concatenate([[days.min() - far], known, [days.max() + far]])
    known.sort()
    until = known[np.searchsorted(known, days)] - days
    since = days - known[np.searchsorted(known, days, side='right') - 1]
    return np.minimum(until, far).astype(int), np.minimum(since, far).astype(int)


def holiday_features(dates, holidays):
    until, since = days_around(dates, holidays['date'], NEAR_HOLIDAY)
    festivals = holidays.loc[holidays['name'].str.contains(FESTIVALS), 'date']
    festival_until, festival_since = days_around(dates, festivals, NEAR_FESTIVAL)
    return {
        'is_holiday': (until == 0).astype(int),
        'days_to_holiday': until,
        'days_since_holiday': since,
        'days_to_festival': festival_until,
        'days_since_festival': festival_since,
    }


def nearest_holiday(date, holidays):
    """The holiday on this date or at most SHOW_NEAR days away, for the website."""
    away = (pd.to_datetime(holidays['date']) - pd.Timestamp(date)).dt.days.abs()
    if away.min() > SHOW_NEAR:
        return None
    day = holidays.loc[away.idxmin(), 'date']
    return {'date': day, 'name': ' / '.join(holidays.loc[holidays['date'] == day, 'name'])}

# ======================================================================
# PART 2 - TRAINING: Random Forest
# A. Route model   passengers on one route at one hour (used for predictions)
# B. Daily model   total passengers on each date, and on the next 90 days
# ======================================================================

TREES = 20
TRAIN_SHARE = 0.8  # learn from the oldest 80%, test on the newest 20%
HALF_LIFE = 120    # days: a row this much older than the newest row counts half
FUTURE_DAYS = 90   # how many days after the last date get a level
LEVEL_DAYS = 120   # a day is Low or High compared with the newest 120 days


def measure(actual, predicted):
    return {
        'mae': round(float(mean_absolute_error(actual, predicted)), 2),
        'rmse': round(float(np.sqrt(mean_squared_error(actual, predicted))), 2),
        'r2': round(float(r2_score(actual, predicted)), 2),
    }


# --------------------------------------------------------------- A. Route model

def make_features(rows):
    """What the model looks at: weekday, weekend, hour, origin, destination."""
    day = pd.to_datetime(rows['date']).dt.dayofweek
    table = pd.DataFrame({
        'day_of_week': day,
        'is_weekend': day.isin([5, 6]).astype(int),
        'hour': rows['time'].str[:2].astype(int),
        'is_holiday': 0,  # see "Holiday effect" below
        'origin': rows['origin'],
        'destination': rows['destination'],
    })
    stations = pd.get_dummies(table[['origin', 'destination']], prefix=['orig', 'dest'])
    return table, pd.concat([table.drop(columns=['origin', 'destination']), stations], axis=1)


def recent_weight(rows):
    """Newer rows count more, because train times and passenger numbers change."""
    date = pd.to_datetime(rows['date'])
    return (0.5 ** ((date.max() - date).dt.days / HALF_LIFE)).to_numpy()


def fit_forest(X, y, table, weight):
    """RandomForestRegressor, made fast for millions of rows.

    Many rows have the same route, weekday and hour. A tree can never separate
    them, so they are grouped: their weighted average and total weight give the
    same kind of tree. Each tree still draws its own random sample from the single rows.
    """
    y = np.asarray(y, dtype=float)
    group_of_row = table.groupby(list(table.columns), sort=False).ngroup().to_numpy()
    groups = X[~table.duplicated().to_numpy()]

    model = RandomForestRegressor(n_estimators=TREES, n_jobs=-1, random_state=42)
    # A tiny fit sets up the scikit-learn object; its trees are replaced below.
    model.fit(groups, np.zeros(len(groups)))
    features = groups.to_numpy(dtype=np.float32)

    def grow(tree, seed):
        sample = np.random.default_rng(seed).integers(0, len(y), len(y))
        group = group_of_row[sample]
        size = np.bincount(group, weights=weight[sample], minlength=len(groups))
        total = np.bincount(group, weights=(weight * y)[sample], minlength=len(groups))
        used = size > 0
        return tree.fit(features[used], total[used] / size[used], sample_weight=size[used])

    seeds = np.random.SeedSequence(42).spawn(TREES)
    model.estimators_ = Parallel(n_jobs=-1, prefer='threads')(
        delayed(grow)(tree, seed) for tree, seed in zip(model.estimators_, seeds)
    )
    return model


# --------------------------------------------------------------- B. Daily model

def day_features(dates, first_date, holidays):
    """What the daily model looks at."""
    date = pd.to_datetime(pd.Series(dates)).reset_index(drop=True)
    return pd.DataFrame({
        'year': date.dt.year,
        'month': date.dt.month,
        'day': date.dt.day,
        'day_of_week': date.dt.dayofweek,
        'day_of_year': date.dt.dayofyear,
        'days_since_start': (date - pd.Timestamp(first_date)).dt.days,
        'is_weekend': date.dt.dayofweek.isin([5, 6]).astype(int),
        **holiday_features(date, holidays),
    })


def level_limits(actual):
    """Split the newest daily totals into four equal parts: Low to Very High."""
    return [int(round(v)) for v in actual[-LEVEL_DAYS:].quantile([0.25, 0.5, 0.75])]


def test_daily(X, y):
    """Hide 90 days, predict them, compare with the real totals. Done four times."""
    tests = []
    for back in (0, 30, 60, 90):
        end = len(y) - back
        start = end - FUTURE_DAYS
        if start < LEVEL_DAYS:  # not enough older dates to learn from
            break
        model = RandomForestRegressor(n_estimators=60, random_state=42, n_jobs=-1).fit(X[:start], y[:start])
        actual, predicted = y[start:end], model.predict(X[start:end])
        limits = level_limits(y[:start])
        steps = np.abs(np.searchsorted(limits, predicted) - np.searchsorted(limits, actual))
        tests.append({
            **measure(actual, predicted),
            'off': np.abs(predicted - actual).mean() / actual.mean() * 100,
            'same': (steps == 0).mean() * 100,
            'near': (steps <= 1).mean() * 100,
        })
    return pd.DataFrame(tests).mean() if tests else None


def daily_predictions(rows):
    """One line per date, then the next 90 days: predicted passengers and level."""
    daily = rows.groupby('date', as_index=False)['ridership'].sum()
    y = daily['ridership']
    holidays = load_holidays()
    X = day_features(daily['date'], daily['date'].iloc[0], holidays)
    test = test_daily(X, y)

    # The final model learns from every date, then also predicts the next 90 days.
    model = RandomForestRegressor(n_estimators=120, random_state=42, n_jobs=-1).fit(X, y)
    first_new = pd.Timestamp(daily['date'].iloc[-1]) + pd.Timedelta(days=1)
    future = pd.Series(pd.date_range(first_new, periods=FUTURE_DAYS).strftime('%Y-%m-%d'))
    dates = pd.concat([daily['date'], future], ignore_index=True)
    predicted = model.predict(day_features(dates, daily['date'].iloc[0], holidays)).round().astype(int)

    low, medium, high = level_limits(y)
    level = np.select([predicted <= low, predicted <= medium, predicted <= high], ['Low', 'Medium', 'High'], 'Very High')
    # Future dates have no actual number yet, so those two columns stay empty.
    actual = y.reindex(range(len(dates))).astype('Int64')
    table = pd.DataFrame({
        'date': dates,
        'actual_ridership': actual,
        'predicted_ridership': predicted,
        'error': predicted - actual,
        'demand_level': level,
    })
    score = lambda name, digits=2: None if test is None else round(float(test[name]), digits)
    return table, {
        'dates': len(daily),
        'from': daily['date'].iloc[0],
        'to': daily['date'].iloc[-1],
        'holdoutMae': score('mae'),
        'holdoutRmse': score('rmse'),
        'holdoutR2': score('r2'),
        'holdoutDates': 0 if test is None else FUTURE_DAYS,
        'percentOff': score('off', 1),
        'sameLevel': score('same', 0),
        'nearLevel': score('near', 0),
        'generatedAt': pd.Timestamp.now().isoformat(),
        'thresholds': {'lowMax': low, 'mediumMax': medium, 'highMax': high},
        'usesHolidays': True,
        # The website reads the level of a chosen date from here.
        'forecast': [
            {'date': row.date, 'passengers': int(row.predicted_ridership), 'level': row.demand_level,
             'holiday': nearest_holiday(row.date, holidays)}
            for row in table[len(daily):].itertuples()
        ],
    }


def run_training(rows):
    """rows: clean rows from part 1, oldest first."""
    start = pd.Timestamp.now()
    y = rows['ridership']
    table, X = make_features(rows)

    print('1/3  Testing: learn from the oldest 80%, predict the newest 20%...')
    split = int(len(rows) * TRAIN_SHARE)
    test_model = fit_forest(X[:split], y[:split], table[:split], recent_weight(rows[:split]))
    scores = measure(y[split:], test_model.predict(X[split:]))

    # The website model learns from every row, so new data is not left out.
    print('2/3  Training the final model with all rows...')
    forest = fit_forest(X, y, table, recent_weight(rows))

    print('3/3  Predicting the total for each date and the next 90 days...')
    daily, daily_scores = daily_predictions(rows)

    scores.update({
        'trainedAt': pd.Timestamp.now().isoformat(),
        'totalRecords': len(rows),
        'processingTime': round((pd.Timestamp.now() - start).total_seconds(), 2),
        'notes': f'Random Forest trained on {len(rows)} records (scores from a time-aware 80:20 split; final model uses all rows).',
        'daily': daily_scores,
    })
    return {'forest': forest, 'columns': list(X.columns), 'daily': daily, 'scores': scores,
            'holiday_effect': holiday_effect(rows)}

# ======================================================================
# PART 2 - TRAINING: holiday effect
# The route model knows weekday and hour, not holidays. This small forest learns
# a factor (1.2 = 20% more people than usual) from the weekday and the distance
# to holidays. The website multiplies the route prediction by it, with the newest
# dates from Google Calendar, so a moved holiday does not need a new training.
# ======================================================================

EFFECT_DAYS = 730     # older years had very different trains
BLOCK_DAYS = 84       # "usual" is the average of the same 12 weeks
MIN_SAME_TRAINS = 4
EFFECT_LIMITS = (0.4, 2.5)


def effect_features(dates, holidays):
    table = pd.DataFrame(holiday_features(dates, holidays))
    table.insert(0, 'day_of_week', pd.to_datetime(pd.Series(dates)).dt.dayofweek.to_numpy())
    return table


def learn_effect(rows, holidays):
    date = pd.to_datetime(rows['date'])
    recent = date > date.max() - pd.Timedelta(days=EFFECT_DAYS)
    rows, date = rows[recent].copy(), date[recent]
    rows['weekday'] = date.dt.dayofweek
    rows['block'] = (date.max() - date).dt.days // BLOCK_DAYS

    # Compare each train with the same route, weekday and hour on the other days
    # nearby. Extra holiday trains are left out: they have nothing to compare with.
    same = rows.groupby(['block', 'origin', 'destination', 'weekday', 'time'])['ridership']
    count = same.transform('size')
    rows['usual'] = (same.transform('sum') - rows['ridership']) / (count - 1).clip(lower=1)
    days = rows[count >= MIN_SAME_TRAINS].groupby('date', as_index=False)[['ridership', 'usual']].sum()
    days = days[days['usual'] > 0]
    factor = (days['ridership'] / days['usual']).clip(*EFFECT_LIMITS)
    return RandomForestRegressor(n_estimators=40, min_samples_leaf=8, random_state=42, n_jobs=-1).fit(
        effect_features(days['date'], holidays), factor)


def holiday_effect(rows):
    """Everything src/lib/holidayEffect.ts needs."""
    holidays = load_holidays()
    forest = learn_effect(rows, holidays)
    trees = []
    for tree in (estimator.tree_ for estimator in forest.estimators_):
        trees.append({
            'feature': tree.feature.tolist(),  # below 0: the end of a branch
            'threshold': tree.threshold.round(2).tolist(),
            'left': tree.children_left.tolist(),
            'right': tree.children_right.tolist(),
            'value': tree.value[:, 0, 0].round(4).tolist(),
        })
    return {
        'columns': list(forest.feature_names_in_),
        'nearHoliday': NEAR_HOLIDAY,
        'nearFestival': NEAR_FESTIVAL,
        'festivals': FESTIVALS,
        'etsStates': ETS_STATES.pattern,
        'trees': trees,
        # Used only when Google Calendar cannot be read.
        'savedHolidays': holidays[holidays['date'] >= rows['date'].max()[:4]].to_dict('records'),
    }

# ======================================================================
# PART 3 - RESULT
# Puts everything the website needs in ml/output/ets_model.zip.
# Keep the file names in step with src/lib/modelPackage.ts.
# ======================================================================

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


def run_result(model, all_rows, rows, summary):
    def as_json(value):
        return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')

    coverage = route_coverage(rows)
    files = {
        'model_forest.bin.gz': forest_file(model['forest']),
        'model_columns.json': as_json(model['columns']),
        'model_metadata.json': as_json(model['scores']),
        'route_coverage.json': as_json(coverage),
        'routeFacts.json': as_json(route_facts(all_rows)),
        'holidayEffect.json': as_json(model['holiday_effect']),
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

# ======================================================================
# START
# ======================================================================

def title(text):
    print(f'\n{"=" * 50}\n  {text}\n{"=" * 50}', flush=True)


def ask(question):
    try:
        return input(question)
    except EOFError:  # nobody can answer here
        return ''


def git(*args):
    return subprocess.run(['git', *args], cwd=os.path.dirname(ML_DIR), capture_output=True)


def get_new_data():
    """Copy new ets_YYYY.csv files from GitHub. A file you changed yourself stays."""
    try:
        if git('fetch', '-q', 'origin', 'main').returncode:
            raise OSError
        listing = git('ls-tree', 'origin/main', 'ml/dataset/').stdout.decode()
    except OSError:
        print('GitHub cannot be reached. Using the files on this computer.')
        return
    for line in listing.splitlines():
        info, path = line.split('\t')
        name, newest = os.path.basename(path), info.split()[2]
        local = os.path.join(DATASET_DIR, name)
        if not re.fullmatch(r'ets_\d{4}\.csv', name):
            continue
        if os.path.exists(local):
            mine = git('hash-object', path).stdout.decode().strip()
            if mine == newest:
                continue
            # Git does not know this version, so it was changed on this computer.
            if git('cat-file', '-e', mine).returncode:
                print(f'{name}: changed on this computer, so your copy is used.')
                continue
        with open(local, 'wb') as handle:
            handle.write(git('cat-file', 'blob', newest).stdout)
        print(f'{name}: new data copied from GitHub.')


def choose_files(years):
    names = sorted(name for name in os.listdir(DATASET_DIR) if re.fullmatch(r'ets_\d{4}\.csv', name))
    print('Data files:', ', '.join(name[4:8] for name in names))
    if not years:
        years = ask('Press Enter to use ALL years, or type the years (example: 2025 2026): ').replace(',', ' ').split()
    chosen = [f'ets_{year}.csv' for year in years]
    missing = [name for name in chosen if name not in names]
    if missing:
        sys.exit(f'Not found in ml/dataset: {", ".join(missing)}')
    return chosen or names


def main():
    title('PART 1 - CLEANING')
    get_new_data()
    files = choose_files(sys.argv[1:])
    all_rows, rows, summary = run_cleaning(files)

    title('PART 2 - TRAINING')
    print('This takes a few minutes. Do not close this window.')
    model = run_training(rows)

    title('PART 3 - RESULT')
    result = run_result(model, all_rows, rows, summary)

    scores = model['scores']
    print(f'Rows used : {scores["totalRecords"]:,}')
    print(f'MAE       : {scores["mae"]}   (average mistake, in passengers)')
    print(f'RMSE      : {scores["rmse"]}')
    print(f'R2        : {scores["r2"]}   (1.0 is perfect)')
    daily = scores['daily']
    print(f'\nLevel for each date: {daily["forecast"][0]["date"]} to {daily["forecast"][-1]["date"]}')
    if daily['percentOff'] is not None:
        print(f'Daily totals are off by about {daily["percentOff"]}%. '
              f'Same level {daily["sameLevel"]:.0f}%, same or next level {daily["nearLevel"]:.0f}%.')
    print(f'\nDONE. Upload this file on the website (Admin > Data & Model):\n{result}')


if __name__ == '__main__':
    sys.stdout.reconfigure(line_buffering=True)  # show every line at once
    try:
        main()
    except SystemExit as stop:
        if stop.code:
            print(f'\nSTOPPED: {stop.code}\nNo new model was made.')
        ask('\nPress Enter to close.')
        sys.exit(1 if stop.code else 0)
    ask('\nPress Enter to close.')
