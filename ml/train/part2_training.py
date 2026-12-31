"""PART 2 of training: teach the Random Forest and measure how good it is.

    A. Route model   passengers on one route at one hour (used for predictions)
    B. Daily model   total passengers on each date, and on the next 90 days
"""
import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from holidays import holiday_features, load_holidays, nearest_holiday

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
        'is_holiday': 0,  # only the daily model uses holidays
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


def run(rows):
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
    return {'forest': forest, 'columns': list(X.columns), 'daily': daily, 'scores': scores}
